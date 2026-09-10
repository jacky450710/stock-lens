import test from "node:test";
import assert from "node:assert/strict";
import { loadTS } from "./load-ts.mjs";
const { institutionalAnomaly } = await loadTS("lib/institutional-anomaly.ts");
const rows = Array.from({ length: 21 }, (_, index) => ({ date: `2026-08-${String(index + 1).padStart(2, "0")}`, foreign: index === 20 ? 5000 : 100, trust: index === 20 ? 4200 : 80, dealer: index === 20 ? 20 : 10, volume: index === 20 ? 30000 : 10000 }));
test("institutional anomaly derives normalized scores and co-buy from the same history", () => {
  const result = institutionalAnomaly(rows);
  assert.ok(result.foreign.zScore >= 3);
  assert.ok(result.trust.zScore >= 3);
  assert.ok(result.foreign.participationRate > 0);
  assert.ok(result.coBuyScore !== null);
  assert.equal(result.signalType, "coBuy");
});
