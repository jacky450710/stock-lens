import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { loadTS } from "../tests/load-ts.mjs";

const { parseTpexDaily, parseTwseMiIndex } = await loadTS("lib/market-daily.ts");
const { canonicalMarketRecord, MARKET_RECORD_VERSION } = await loadTS(
  "lib/canonical-market.ts",
);

const compactDate = process.argv[2] || "20260909";
const tradeDate = `${compactDate.slice(0, 4)}-${compactDate.slice(4, 6)}-${compactDate.slice(6, 8)}`;
const twseEndpoint = `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?response=json&type=ALLBUT0999&date=${compactDate}`;
const tpexEndpoint =
  "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes";
const getJson = async (url) => {
  const response = await fetch(url, {
    headers: { "User-Agent": "StockLens-Market-Verification/1.0" },
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.json();
};

const fromFileOrNetwork = async (file, endpoint) =>
  file ? JSON.parse(await readFile(file, "utf8")) : getJson(endpoint);
const [twseRaw, tpexRaw] = await Promise.all([
  fromFileOrNetwork(process.env.STOCK_LENS_TWSE_RAW_FILE, twseEndpoint),
  fromFileOrNetwork(process.env.STOCK_LENS_TPEX_RAW_FILE, tpexEndpoint),
]);
const twse = parseTwseMiIndex(twseRaw, compactDate).filter((row) =>
  /^\d{4}$/.test(row.symbol),
);
const tpex = parseTpexDaily(tpexRaw).filter(
  (row) => /^\d{4}$/.test(row.symbol) && row.tradeDate === tradeDate,
);

const verify = (record, market) => {
  const canonical = canonicalMarketRecord(
    {
      ...record,
      market,
      fetchedAt: new Date().toISOString(),
    },
    { symbol: record.symbol, tradeDate },
  );
  assert.equal(canonical.status, "valid");
  const heatmap = {
    close: canonical.close,
    changePercent: canonical.changePercent,
    turnoverValue: canonical.turnoverValue,
  };
  const stockCard = {
    close: canonical.close,
    previousClose: canonical.previousClose,
    changePercent: canonical.changePercent,
  };
  assert.equal(heatmap.close, record.close);
  assert.equal(heatmap.changePercent, record.changePercent);
  assert.equal(heatmap.turnoverValue, record.turnoverValue);
  assert.equal(stockCard.close, record.close);
  assert.equal(stockCard.previousClose, record.previousClose);
  assert.equal(stockCard.changePercent, record.changePercent);
  return { canonical, heatmap, stockCard };
};

const twseSample = twse.filter((row) => row.close && row.previousClose && row.turnoverValue !== null).slice(0, 50);
const tpexSample = tpex.filter((row) => row.close && row.previousClose && row.turnoverValue !== null).slice(0, 50);
const failures = [];
for (const [market, sample] of [["上市", twseSample], ["上櫃", tpexSample]]) {
  for (const row of sample) {
    try {
      verify(row, market);
    } catch (error) {
      failures.push({ symbol: row.symbol, market, error: String(error) });
    }
  }
}

const requested = ["2344", "7769", "2330", "2408", "2454", "2303"].map(
  (symbol) => {
    const parsed = twse.find((row) => row.symbol === symbol);
    if (!parsed) return { symbol, error: "not_found_in_official_raw" };
    const layers = verify(parsed, "上市");
    return {
      symbol,
      market: "上市",
      sourceEndpoint: twseEndpoint,
      raw: parsed.raw,
      parsed,
      canonical: layers.canonical,
      snapshot: layers.heatmap,
      ui: {
        heatmapChangePercent: layers.heatmap.changePercent,
        stockCardClose: layers.stockCard.close,
        stockCardChangePercent: layers.stockCard.changePercent,
      },
    };
  },
);

console.log(
  JSON.stringify(
    {
      tradeDate,
      cacheVersion: MARKET_RECORD_VERSION,
      officialCounts: { twse: twse.length, tpex: tpex.length },
      regression: {
        requested: twseSample.length + tpexSample.length,
        passed: twseSample.length + tpexSample.length - failures.length,
        failed: failures.length,
        twsePassed: twseSample.length - failures.filter((x) => x.market === "上市").length,
        tpexPassed: tpexSample.length - failures.filter((x) => x.market === "上櫃").length,
        unavailable: failures,
      },
      requested,
    },
    null,
    2,
  ),
);
if (failures.length || twseSample.length < 50 || tpexSample.length < 50)
  process.exitCode = 1;
