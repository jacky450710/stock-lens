import {classificationFor,classificationSnapshot} from "./classification-snapshot";
import {CLASSIFICATION_VERSION} from "./market-themes";
import {MARKET_RECORD_VERSION,canonicalMarketRecord} from "./canonical-market";
function normalStock(row: any) {
  return (
    /^\d{4}$/.test(String(row.id || "")) &&
    !/^0/.test(String(row.id || "")) &&
    Number(row.turnover) > 0
  );
}
export function buildMarketHeatmap(flow: any) {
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

