import { memberToken, supabaseFailure } from "@/lib/supabase-server";
import { CLASSIFICATION_VERSION, classifyStock } from "@/lib/market-themes";
import { readSnapshot, writeSnapshot } from "@/lib/server-snapshot";
import {
  MARKET_RECORD_VERSION,
  canonicalMarketRecord,
} from "@/lib/canonical-market";

const snapshotKey = `market-heatmap:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}`;
const flowKey = `market-flow:summary:${CLASSIFICATION_VERSION}`;
const legacyFlowKey = "market-flow:summary";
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
    records = (flow?.rows || []).filter(normalStock).map((row: any) =>
      canonicalMarketRecord({
        symbol: String(row.id),
        name: String(row.name || row.id),
        market: row.market || "",
        tradeDate: row.tradeDate || flow.date,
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
      }),
    );
  const stocks = records
    .filter(
      (record: any) =>
        record.status === "valid" && record.tradeDate === flow.date,
    )
    .map((record: any) => {
      const row = (flow.rows || []).find(
          (x: any) => String(x.id) === record.symbol,
        ),
        inferred = classifyStock(record.symbol, null),
        c = row?.classificationConfidence
          ? {
              primarySector: row.primarySector,
              theme: row.theme,
              subSector: row.subSector,
              classificationSource: row.classificationSource,
              classificationConfidence: row.classificationConfidence,
              lastVerified: row.lastVerified,
            }
          : inferred,
        trusted = c.classificationConfidence !== "Low";
      return {
        ...record,
        turnoverValue: record.turnoverValue,
        changePercent: record.changePercent,
        primarySector: trusted ? c.primarySector : "其他／待分類",
        theme: trusted ? c.theme : "待分類",
        subSector: trusted ? c.subSector : "待分類",
        classificationSource: c.classificationSource,
        classificationConfidence: c.classificationConfidence,
        lastVerified: c.lastVerified,
        dataDate: record.tradeDate,
      };
    })
    .sort((a: any, b: any) => b.turnoverValue - a.turnoverValue);
  return {
    stocks,
    dataDate: flow.date,
    fetchedAt,
    source: "TWSE＋TPEx 每日收盤官方成交金額",
    classificationVersion: CLASSIFICATION_VERSION,
    marketRecordVersion: MARKET_RECORD_VERSION,
    count: stocks.length,
    unavailableCount: records.length - stocks.length,
  };
}

export async function GET(req: Request) {
  try {
    await memberToken(req);
    const p = new URL(req.url).searchParams,
      force = p.get("refresh") === "1" || p.get("background") === "1";
    const hit = memory.get(snapshotKey);
    if (!force && hit && Date.now() - hit.at < 300_000)
      return Response.json({ ...hit.data, cacheStatus: "memory" });
    if (!force) {
      const stored = await readSnapshot<any>(snapshotKey);
      if (stored?.data?.stocks?.length)
        return Response.json({
          ...stored.data,
          cacheStatus: "snapshot",
          snapshotUpdatedAt: new Date(stored.updatedAt).toISOString(),
        });
    }
    const flow =
      (await readSnapshot<any>(flowKey)) ||
      (await readSnapshot<any>(legacyFlowKey));
    if (!flow?.data?.rows?.length) throw Error("尚無最近有效成交資料快照");
    const data = build(flow.data);
    memory.set(snapshotKey, { at: Date.now(), data });
    await writeSnapshot(snapshotKey, data, data.dataDate);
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
