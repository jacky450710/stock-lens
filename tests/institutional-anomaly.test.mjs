import test from "node:test";
import assert from "node:assert/strict";
import { loadTS } from "./load-ts.mjs";
const { institutionalAnomaly, anomalyRowsFromReplay, anomalyCandidates } = await loadTS("lib/institutional-anomaly.ts");
const rows = Array.from({ length: 21 }, (_, index) => ({ date: `2026-08-${String(index + 1).padStart(2, "0")}`, foreign: index === 20 ? 5000 : 100, trust: index === 20 ? 4200 : 80, dealer: index === 20 ? 20 : 10, volume: index === 20 ? 30000 : 10000 }));
test("institutional anomaly derives normalized scores and co-buy from the same history", () => {
  const result = institutionalAnomaly(rows);
  assert.ok(result.foreign.zScore >= 3);
  assert.ok(result.trust.zScore >= 3);
  assert.ok(result.foreign.participationRate > 0);
  assert.ok(result.coBuyScore !== null);
  assert.equal(result.signalType, "coBuy");
});

test("4104 direction regression: one canonical institution record cannot enter both anomaly sides", () => {
  const positive = institutionalAnomaly(rows.map((row, index) => ({ ...row, foreign: index === 20 ? 339489 : 100 })));
  assert.equal(anomalyCandidates(positive, "buy", "foreign").length, 1);
  assert.equal(anomalyCandidates(positive, "sell", "foreign").length, 0);
  const negative = institutionalAnomaly(rows.map((row, index) => ({ ...row, foreign: index === 20 ? -339489 : -100 })));
  assert.equal(anomalyCandidates(negative, "buy", "foreign").length, 0);
  assert.equal(anomalyCandidates(negative, "sell", "foreign").length, 1);
});

test("market ranking omits incomplete histories instead of zero-filling them", () => {
  const frames = Array.from({ length: 20 }, (_, index) => ({ date: `2026-08-${String(index + 1).padStart(2, "0")}`, rows: [{ id: "2330", foreign: index === 19 ? 900 : 100, trust: index === 19 ? 500 : 40, dealer: 5 }] }));
  const latest = [{ id: "2330", name: "台積電", market: "上市", volume: 1000, total: 1400, foreign: 900, trust: 500, dealer: 5 }];
  assert.equal(anomalyRowsFromReplay(frames, latest).length, 1);
  assert.equal(anomalyRowsFromReplay(frames.slice(1), latest).length, 0);
});
