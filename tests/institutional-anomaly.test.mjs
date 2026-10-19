import test from "node:test";
import assert from "node:assert/strict";
import { loadTS } from "./load-ts.mjs";
const { institutionalAnomaly, anomalyRowsFromReplay, anomalyCandidates } = await loadTS("lib/institutional-anomaly.ts");
const rows = Array.from({ length: 21 }, (_, index) => ({ date: `2026-08-${String(index + 1).padStart(2, "0")}`, foreign: index === 20 ? 500000 : 10000+index*100, trust: index === 20 ? 420000 : 8000+index*50, dealer: index === 20 ? 2000 : 1000+index*10, volume: 1000000,turnoverValue:100000000 }));
test("institutional anomaly derives normalized scores and co-buy from the same history", () => {
  const result = institutionalAnomaly(rows);
  assert.ok(result.foreign.zScore >= 3);
  assert.ok(result.trust.zScore >= 3);
  assert.ok(result.foreign.participationRate > 0);
  assert.ok(result.coBuyScore !== null);
  assert.equal(result.signalType, "coBuy");
});

test("4104 direction regression: one canonical institution record cannot enter both anomaly sides", () => {
  const positive = institutionalAnomaly(rows.map((row, index) => ({ ...row, foreign: index === 20 ? 339489 : 100+index })));
  assert.equal(anomalyCandidates(positive, "buy", "foreign").length, 1);
  assert.equal(anomalyCandidates(positive, "sell", "foreign").length, 0);
  const negative = institutionalAnomaly(rows.map((row, index) => ({ ...row, foreign: index === 20 ? -339489 : -100-index })));
  assert.equal(anomalyCandidates(negative, "buy", "foreign").length, 0);
  assert.equal(anomalyCandidates(negative, "sell", "foreign").length, 1);
});

test("market ranking omits incomplete histories instead of zero-filling them", () => {
  const frames = rows.map(row=>({date:row.date,rows:[{id:'2330',...row,priceDataDate:row.date,turnover:row.turnoverValue}]}));
  const latest = [{ id: "2330", name: "台積電", market: "上市", volume: 1000, total: 1400, foreign: 900, trust: 500, dealer: 5 }];
  assert.equal(anomalyRowsFromReplay(frames, latest).length, 1);
  assert.equal(anomalyRowsFromReplay(frames.slice(1), latest).length, 0);
});
