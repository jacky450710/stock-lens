import {classificationFor,classificationSnapshot} from '@/lib/classification-snapshot';
import {readClassifiedFlow} from '@/lib/classified-flow-cache';
import {refreshMarketFlow} from '@/app/api/market-flow/route';
import { memberToken, supabaseFailure } from "@/lib/supabase-server";
import { CLASSIFICATION_VERSION, classifyStock } from "@/lib/market-themes";
import { readSnapshot, writeSnapshot } from "@/lib/server-snapshot";
import {captureOutcomePriceDay,matureSignalOutcomesV1B} from '@/lib/signal-history-outcome-reader';
import {
  MARKET_RECORD_VERSION,
  canonicalMarketRecord,
} from "@/lib/canonical-market";

const snapshotKey = `market-heatmap:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2`;
const flowKey = `market-flow:summary:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2:anomaly-v1`;
const memory = new Map<string, { at: number; data: any }>();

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

export async function GET(req: Request) {
  try {
    await memberToken(req);
    const p = new URL(req.url).searchParams,
      force = p.get("refresh") === "1" || p.get("background") === "1",
      rebuild = p.get("rebuild") === "1";
    const hit = memory.get(snapshotKey);
    if (!force && !rebuild && hit && Date.now() - hit.at < 300_000)
      return Response.json({ ...hit.data, cacheStatus: "memory" });
    if (!force && !rebuild) {
      const stored = await readSnapshot<any>(snapshotKey);
      if (stored?.data?.stocks?.length)
        return Response.json({
          ...stored.data,
          cacheStatus: "snapshot",
          snapshotUpdatedAt: new Date(stored.updatedAt).toISOString(),
        });
    }
    const refreshed = force ? await refreshMarketFlow(new Request(new URL('/api/market-flow?refresh=1',req.url),{headers:req.headers})) : null;
    if(refreshed&&!refreshed.ok)return refreshed;
    const flow = refreshed ? {data:await refreshed.json()} : await readClassifiedFlow("summary");
    if (!flow?.data?.rows?.length) throw Error("尚無最近有效成交資料快照");
    if(flow.data.status==='official_data_pending'&&flow.data.cacheStatus==='official_data_pending'){
      const previous=await readSnapshot<any>(snapshotKey);
      if(previous?.data?.stocks?.length)return Response.json({...previous.data,status:'official_data_pending',requestedDate:flow.data.requestedDate,latestOfficialDate:flow.data.latestOfficialDate,sourceLatestDate:flow.data.sourceLatestDate,parsedLatestDate:flow.data.parsedLatestDate,checkedAt:flow.data.checkedAt,cacheStatus:'official_data_pending'},{headers:{'Cache-Control':'no-store'}});
    }
    const data = {...build(flow.data),status:flow.data.status||'ready',requestedDate:flow.data.requestedDate,latestOfficialDate:flow.data.latestOfficialDate,sourceLatestDate:flow.data.sourceLatestDate,parsedLatestDate:flow.data.parsedLatestDate};
    if (data.stocks.length < 100)
      throw Error("INVALID_MARKET_DATA：有效行情筆數不足，保留前次已驗證快照");
    memory.set(snapshotKey, { at: Date.now(), data });
    await writeSnapshot(snapshotKey, data, data.dataDate);
    // A completed canonical close is the only V1B price input. Outcome failures
    // cannot replace or delay the valid heatmap response.
    try {await captureOutcomePriceDay(data);await matureSignalOutcomesV1B()}
    catch(e){console.error('Signal outcomes pending',e instanceof Error?e.message:String(e))}
    return Response.json(
      { ...data, cacheStatus: "refreshed" },
      {
        headers: {
          "Cache-Control":
            p.get("refresh") === "1"
              ? "no-store"
              : "public, max-age=30, stale-while-revalidate=300",
        },
      },
    );
  } catch (e) {
    return supabaseFailure(e);
  }
}
