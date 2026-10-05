import {classificationFor,classificationSnapshot} from '@/lib/classification-snapshot';
import {readLatestOfficialQuotes} from '@/lib/market-quote-snapshot';
import { GET as marketFlowGET } from "@/app/api/market-flow/route";
import {marketSnapshotFresh} from "@/lib/latest-trading-day";
import { memberToken, supabaseFailure } from "@/lib/supabase-server";
import { CLASSIFICATION_VERSION, classifyStock } from "@/lib/market-themes";
import { readSnapshot, writeSnapshot } from "@/lib/server-snapshot";
import {
  MARKET_RECORD_VERSION,
  canonicalMarketRecord,
} from "@/lib/canonical-market";

const snapshotKey = `market-heatmap:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2`;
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
    dateValidation: flow.dateValidation,
    marketCoverage: flow.marketCoverage,
    warnings: flow.warnings,
    sourceDiagnostics: flow.sourceDiagnostics,
    institutionalDate: flow.dateValidation==='official-quotes-v1'?null:flow.institutionalDate || flow.date,
    quoteRevision:flow.quoteRevision||null,
    checkedAt: flow.checkedAt,
    fetchedAt,
    source: flow.source,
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
      force = p.get("refresh") === "1" || p.get("background") === "1";
    const [quoteSnapshot,storedHeatmap]=await Promise.all([readLatestOfficialQuotes(),readSnapshot<any>(snapshotKey)]);
    // Compare source revision even for cached reads: quote-first publication
    // cannot be hidden by an old institutional-derived memory/D1 heatmap.
    if((!force||p.get('cached')==='1'||p.get('derived')==='1')&&quoteSnapshot && (!storedHeatmap?.data?.dataDate||quoteSnapshot.date>=storedHeatmap.data.dataDate) && quoteSnapshot.quoteRevision!==storedHeatmap?.data?.quoteRevision){
      const data=build(quoteSnapshot);if(data.stocks.length>=100){await writeSnapshot(snapshotKey,data,data.dataDate);memory.set(snapshotKey,{at:Date.now(),data});return Response.json({...data,cacheStatus:'quotes-refreshed'},{headers:{'Cache-Control':'no-store'}})}
    }
    if(p.get('derived')==='1'&&quoteSnapshot&&storedHeatmap?.data?.quoteRevision===quoteSnapshot.quoteRevision)return Response.json({...storedHeatmap.data,cacheStatus:'unchanged'},{headers:{'Cache-Control':'no-store'}});
    if(p.get('cached')==='1'){return Response.json(storedHeatmap?.data?.stocks?.length?{...storedHeatmap.data,cacheStatus:'snapshot'}:{status:'BUILDING',stocks:[]},{status:storedHeatmap?.data?.stocks?.length?200:202,headers:{'Cache-Control':'no-store'}})}
    const hit = memory.get(snapshotKey);
    if (!force && hit && marketSnapshotFresh(hit.data))
      return Response.json({ ...hit.data, cacheStatus: "memory" }, {headers: {"Cache-Control": "no-store"}});
    if (!force) {
      const stored = await readSnapshot<any>(snapshotKey);
      if (stored?.data?.stocks?.length && marketSnapshotFresh(stored.data))
        return Response.json({
          ...stored.data,
          cacheStatus: "snapshot",
          snapshotUpdatedAt: new Date(stored.updatedAt).toISOString(),
        }, {headers: {"Cache-Control": "no-store"}});
    }
    // The UI passes derived=1 only after successful source refresh. Direct callers
    // of refresh=1 must fetch official sources themselves, not rebuild an old DB row.
    const sourceURL = new URL('/api/market-flow', req.url);
    if(!force||p.get('derived')==='1')sourceURL.searchParams.set('cached','1');
    if (force && p.get('derived') !== '1') sourceURL.searchParams.set('refresh', '1');
    const response = await marketFlowGET(new Request(sourceURL, {headers: req.headers}));
    if (!response.ok) throw Error('官方市場資料更新失敗，保留前次快照');
    const flow = {data: await response.json()};
    const newestQuotes=await readLatestOfficialQuotes();
    if (!flow?.data?.rows?.length&&!newestQuotes?.rows?.length) throw Error("尚無最近有效成交資料快照");
    const data = build(newestQuotes&&(!flow.data.date||newestQuotes.date>=flow.data.date)?newestQuotes:flow.data);
    if (data.stocks.length < 100)
      throw Error("INVALID_MARKET_DATA：有效行情筆數不足，保留前次已驗證快照");
    await writeSnapshot(snapshotKey, data, data.dataDate);
    memory.set(snapshotKey, { at: Date.now(), data });
    return Response.json(
      { ...data, cacheStatus: "refreshed" },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (e) {
    return supabaseFailure(e);
  }
}
