import {withLockedApi} from '@/lib/locked-request-access';
import {classificationFor,classificationSnapshot} from '@/lib/classification-snapshot';
import {env} from 'cloudflare:workers';
import {readFullHeatmap,heatmapReadStatus} from '@/lib/heatmap-snapshot-reader';
import {readSourceHeatmap,verifyHeatmapReader,signedHeatmap} from '@/lib/heatmap-read-transport';
import {readClassifiedFlow} from '@/lib/classified-flow-cache';
import { memberToken, supabaseFailure } from "@/lib/supabase-server";
import { CLASSIFICATION_VERSION, classifyStock } from "@/lib/market-themes";
import { readSnapshot, writeSnapshot } from "@/lib/server-snapshot";
import {
  MARKET_RECORD_VERSION,
  canonicalMarketRecord,
} from "@/lib/canonical-market";

const snapshotKey = `market-heatmap:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2`;
const flowKey = `market-flow:summary:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2:anomaly-v1`;


function normalStock(row: any) {
  return (
    /^\d{4}$/.test(String(row.id || "")) &&
    !/^0/.test(String(row.id || "")) &&
    Number(row.turnover) > 0
  );
}
function build(flow: any) {
  const fetchedAt = new Date().toISOString(),
    records = [...new Map((flow?.rows || []).map((r:any)=>[String(r.id),r])).values()].filter(normalStock).map((row: any) => {
      const symbol = String(row.id);
      return canonicalMarketRecord(
        {
          symbol,
          name: String(row.name || row.id),
          market: row.market || "",
          tradeDate: row.tradeDate,
          open: row.open,
          high: row.high,
          low: row.low,
          close: row.close,
          previousClose: row.previousClose,
          previousTradeDate: row.previousTradeDate,
          change: row.change,
          changePercent: row.changePct,
          volume: row.volume,
          turnoverValue: row.turnover,
          source: row.market === "上櫃" ? "TPEx 每日收盤" : "TWSE 每日收盤",
          fetchedAt,
        },
        { symbol, tradeDate: flow.date },
      );
    });
  const stocks = records
    .filter(
      (record: any) =>
        record.status === "valid" && record.tradeDate === flow.date,
    )
    .map((record: any) => {
      const c=classificationFor(record.symbol),trusted=c.classificationConfidence!=='Low';
      return {
        ...record,
        turnoverValue: record.turnoverValue,
        changePercent: record.changePercent,
        ...c,
        primarySector: trusted ? c.primarySector : "其他／待分類",
        theme: trusted ? c.theme : "待分類",
        subSector: trusted ? c.subSector : "待分類",
        tags:c.tags,
        classificationSource: c.classificationSource,
        classificationConfidence: c.classificationConfidence,
        lastVerified: c.lastVerified,
        dataDate: record.tradeDate,
      };
    })
    .sort((a: any, b: any) => b.turnoverValue - a.turnoverValue);
  return {
    stocks,
    dataDate: flow.marketDate || flow.date,
    institutionalDate: flow.institutionalDate || flow.date,
    checkedAt: fetchedAt,
    fetchedAt,
    source: "TWSE＋TPEx 每日收盤官方成交金額",
    classificationVersion: CLASSIFICATION_VERSION,
    marketRecordVersion: MARKET_RECORD_VERSION,
    rawFetchedAt: flow.rawFetchedAt || null,
    snapshotGeneratedAt: fetchedAt,
    classificationGeneratedAt:classificationSnapshot.generatedAt,
    classificationSourceVersion:classificationSnapshot.sourceVersion,
    marketTurnover:stocks.reduce((sum:any,s:any)=>sum+s.turnoverValue,0),
    count: stocks.length,
    unavailableCount: records.length - stocks.length,
  };
}

export async function refreshHeatmapFromSnapshot(options:{publish?:boolean}={}){
 const flow=await readClassifiedFlow('summary');if(!flow?.data?.rows?.length)throw Error('TRUSTED_FLOW_NOT_READY');
 const data=build(flow.data);if(data.stocks.length<100)throw Error('INVALID_MARKET_DATA');
 if(options.publish===false)return {snapshotKey,data};
 await writeSnapshot(snapshotKey,data,data.dataDate);return data;
}
async function GETImpl(req:Request){try{
 await memberToken(req);const url=new URL(req.url),service=url.searchParams.has('protocol');
 const reader=service?await verifyHeatmapReader(req):null;
 let data:any=null,upstreamUnavailable=false;
 if((env as any).PREMIUM_DATA_UPSTREAM){try{data=await readSourceHeatmap();}catch{upstreamUnavailable=true;}}
 if(!data){const stored=await readSnapshot<any>(snapshotKey,url.searchParams.has('refresh'));data=await readFullHeatmap(stored);}
 if(!data?.stocks?.length)return Response.json({error:'目前缺少可驗證的完整行情參照，保留最近有效資料。',updatePending:false,diagnostics:heatmapReadStatus()},{status:503,headers:{'Cache-Control':'no-store'}});
 const result={...data,upstreamUnavailable,cacheStatus:'trusted-universe',updatePending:false,revalidated:url.searchParams.has('refresh'),refreshScope:'published-snapshots-only'};
 if(reader)return signedHeatmap(result,reader);
 return Response.json(result,{headers:{'Cache-Control':'private, max-age=10, stale-while-revalidate=60'}});
 }catch(e){if(e instanceof Error&&e.message==='HEATMAP_READER_UNAUTHORIZED')return Response.json({error:'Forbidden'},{status:403,headers:{'Cache-Control':'no-store'}});return supabaseFailure(e)}}

export const GET=withLockedApi(GETImpl);
