import test from "node:test";
import assert from "node:assert/strict";
import { loadTS } from "./load-ts.mjs";

const { adjustDailyBars, aggregateBars, adjustmentActions } = await loadTS(
  "lib/timeframes.ts",
);
const bars = [
  { date: "2026-09-07", open: 10, high: 12, low: 9, close: 11, volume: 100 },
  { date: "2026-09-08", open: 11, high: 13, low: 10, close: 12, volume: 200 },
  { date: "2026-09-14", open: 12, high: 15, low: 11, close: 14, volume: 300 },
  { date: "2026-10-01", open: 14, high: 16, low: 13, close: 15, volume: 400 },
];

test("weekly and monthly OHLC use actual first/last valid trading bars", () => {
  const week = aggregateBars(bars, "week"), month = aggregateBars(bars, "month");
  assert.deepEqual(week[0], { date: "2026-09-08", open: 10, high: 13, low: 9, close: 12, volume: 300, turnoverValue:null });
  assert.deepEqual(month[0], { date: "2026-09-14", open: 10, high: 15, low: 9, close: 14, volume: 600, turnoverValue:null });
});

test("adjusted daily uses source reference factor without inferring chart gaps", () => {
  const actions = adjustmentActions([{ date: "2026-09-14", before_price: 100, after_price: 80 }]);
  const adjusted = adjustDailyBars(bars, actions);
  assert.equal(adjusted[0].adjustmentFactor, 0.8);
  assert.equal(adjusted[0].close, 8.8);
  assert.equal(adjusted[2].adjustmentFactor, 1);
  assert.equal(adjusted[0].volume, 100);
});
