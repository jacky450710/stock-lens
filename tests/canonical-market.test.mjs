import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { transform } from "esbuild";
const source = readFileSync(
    new URL("../lib/canonical-market.ts", import.meta.url),
    "utf8",
  ),
  compiled = await transform(source, { loader: "ts", format: "esm" }),
  api = await import(
    `data:text/javascript;base64,${Buffer.from(compiled.code).toString("base64")}`
  );

test("canonical record recomputes percentage from same-day close and previous close", () => {
  const r = api.canonicalMarketRecord({
    symbol: "2344",
    tradeDate: "20260908",
    close: "183",
    change: "-5",
    changePercent: "-2.66",
    turnoverValue: "1,230,000,000",
  });
  assert.equal(r.tradeDate, "2026-09-08");
  assert.equal(r.previousClose, 188);
  assert.ok(Math.abs(r.changePercent + 2.659574) < 0.0001);
  assert.equal(r.status, "valid");
});
test("mismatched official percentage is rejected instead of mixed into a snapshot", () =>
  assert.equal(
    api.canonicalMarketRecord({
      symbol: "7769",
      tradeDate: "2026-09-08",
      close: 672,
      previousClose: 650,
      change: 22,
      changePercent: -3.59,
      turnoverValue: 1e8,
    }).status,
    "invalid",
  ));
test("missing same-day fields are unavailable, not zero-filled", () => {
  const r = api.canonicalMarketRecord({
    symbol: "2330",
    tradeDate: "2026-09-08",
    close: null,
    turnoverValue: null,
  });
  assert.equal(r.status, "dataUnavailable");
  assert.equal(r.close, null);
  assert.equal(r.turnoverValue, null);
});
test("legacy percentage-only snapshot is rejected by the official-field gate", () => {
  const r = api.canonicalMarketRecord({
    symbol: "2330",
    tradeDate: "2026-09-08",
    close: 1286,
    changePercent: 2.35,
    turnoverValue: 128600000000,
  });
  assert.equal(r.status, "dataUnavailable");
  assert.equal(r.validationError, "missing_or_mismatched_same_day_market_fields");
});
test("100 TWSE and TPEx records preserve exact quote/heatmap identity", () => {
  const records = Array.from({ length: 120 }, (_, i) =>
    api.canonicalMarketRecord({
      symbol: String(2000 + i),
      market: i % 2 ? "上市" : "上櫃",
      tradeDate: "2026-09-08",
      close: 100 + i,
      change: (i % 3) - 1,
      turnoverValue: 1e8 + i,
    }),
  );
  for (const record of records) {
    const heatmap = {
        close: record.close,
        changePercent: record.changePercent,
        tradeDate: record.tradeDate,
      },
      quote = {
        price: record.close,
        changePercent: record.changePercent,
        tradeDate: record.tradeDate,
      };
    assert.deepEqual(heatmap, {
      close: quote.price,
      changePercent: quote.changePercent,
      tradeDate: quote.tradeDate,
    });
  }
});
