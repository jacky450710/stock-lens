import { test } from 'node:test';
import assert from 'node:assert/strict';
import archived from '../lib/etf-verified-snapshots.json' with { type: 'json' };
import { compareFullHoldings, ETF_SOURCES } from '../lib/etf-holdings.ts';
import { calculateEtfCapitalResonance } from '../lib/etf-resonance.ts';

const symbols = ['0050', '0056', '00878', '00981A'];
const names = { A: '甲公司', B: '乙公司', C: '丙公司', D: '丁公司', E: '戊公司' };
function pair(etfSymbol, before, after, previousDate = '2026-09-23', currentDate = '2026-09-24') {
  const snapshot = (weights, disclosureDate) => ({
    etfSymbol, disclosureDate, complete: true, expectedCount: Object.keys(weights).length,
    records: Object.entries(weights).map(([stockSymbol, weight]) =>
      ({ etfSymbol, stockSymbol, stockName: names[stockSymbol], weight, disclosureDate })),
  });
  return { previous: snapshot(before, previousDate), current: snapshot(after, currentDate) };
}
const inputs = [
  pair('0050', { A: 10, B: 10, C: 10, D: 10 }, { A: 11, B: 9, C: 11, D: 11 }),
  pair('0056', { A: 10, B: 10, C: 10, D: 10 }, { A: 12, B: 8, C: 9, D: 11 }),
  pair('00878', { A: 10, B: 10, C: 10, D: 10 }, { A: 9, B: 8, C: 10, D: 9 }),
  pair('00981A', { A: 10, B: 10, C: 10, D: 10 }, { A: 11, B: 9, C: 11, D: 9 }),
];
const byId = result => Object.fromEntries(result.stocks.map(row => [row.stockSymbol, row]));

test('multiple ETFs add; active and passive move the same way without an invented score', () => {
  const result = calculateEtfCapitalResonance(inputs), a = byId(result).A;
  assert.equal(a.resonanceDirection, 'added');
  assert.equal(a.resonanceEtfCount, 3);
  assert.equal(a.addedEtfCount, 3);
  assert.equal(a.reducedEtfCount, 1);
  assert.deepEqual(a.activePassiveResonance, { matched: true, direction: 'added' });
  assert.equal(a.aggregateWeightChange, 3);
  assert.equal(a.etfs.find(row => row.etfSymbol === '00981A').etfType, 'active');
  assert.equal(a.etfs.find(row => row.etfSymbol === '0050').etfName, ETF_SOURCES['0050'].name);
  assert.equal(result.addedRanking[0].stockSymbol, 'A');
});
test('multiple ETFs reduce, including the active/passive alignment', () => {
  const result = calculateEtfCapitalResonance(inputs), b = byId(result).B;
  assert.equal(b.resonanceDirection, 'reduced');
  assert.equal(b.reducedEtfCount, 4);
  assert.equal(b.activeReducedCount, 1);
  assert.equal(b.passiveReducedCount, 3);
  assert.deepEqual(b.activePassiveResonance, { matched: true, direction: 'reduced' });
  assert.equal(result.reducedRanking[0].stockSymbol, 'B');
});
test('balanced additions and reductions are mixed, not two directional signals', () => {
  const result = calculateEtfCapitalResonance(inputs), d = byId(result).D;
  assert.equal(d.addedEtfCount, 2);
  assert.equal(d.reducedEtfCount, 2);
  assert.equal(d.resonanceDirection, 'mixed');
  assert.equal(d.resonanceEtfCount, 0);
  assert.equal(d.activePassiveResonance.matched, true); // active and 00878 both reduce
  assert(!result.addedRanking.includes(d));
  assert(!result.reducedRanking.includes(d));
});
test('unchanged membership does not contribute to resonance', () => {
  const rows = [
    pair('0050', { A: 10 }, { A: 10 }),
    pair('0056', { A: 10 }, { A: 10 }),
    pair('00981A', { A: 10 }, { A: 10 }),
  ];
  const a = byId(calculateEtfCapitalResonance(rows)).A;
  assert.equal(a.resonanceDirection, 'neutral');
  assert.equal(a.resonanceEtfCount, 0);
  assert.equal(a.activePassiveResonance.matched, false);
  assert.equal(a.etfs.length, 3);
});
test('new and removed are recognized only after both complete snapshots pass', () => {
  const rows = [
    pair('0050', { A: 10, B: 20 }, { A: 11, C: 19 }),
    pair('00981A', { A: 10, B: 20 }, { A: 11, C: 19 }),
  ];
  const result = byId(calculateEtfCapitalResonance(rows));
  assert.equal(result.B.removedEtfCount, 2);
  assert.equal(result.C.newEtfCount, 2);
  assert.equal(result.B.addedEtfCount, 0);
  assert.equal(result.C.reducedEtfCount, 0);
  assert.equal(result.B.etfs[0].currentWeight, 0); // canonical comparator after two full snapshots
  assert.equal(result.C.etfs[0].previousWeight, 0);
  assert.equal(result.B.resonanceDirection, 'neutral');
  assert.equal(result.C.resonanceDirection, 'neutral');
});
test('different dates are excluded with individual intervals and a reason', () => {
  const mismatch = pair('00981A', { A: 10 }, { A: 11 }, '2026-09-22', '2026-09-23');
  const result = calculateEtfCapitalResonance([...inputs.slice(0, 3), mismatch]);
  assert.deepEqual(result.includedEtfs, symbols.slice(0, 3));
  assert.equal(result.excludedEtfs[0].etfSymbol, '00981A');
  assert.match(result.excludedEtfs[0].reason, /不相容/);
  assert.equal(result.excludedEtfs[0].previousDate, '2026-09-22');
  assert.equal(result.excludedEtfs[0].currentDate, '2026-09-23');
  assert.equal(byId(result).A.activePassiveResonance.matched, false);
});
test('ranking compares count, then active/passive, then absolute weight change', () => {
  const rows = [
    pair('0050', { A: 10, B: 10, C: 10 }, { A: 10.01, B: 11, C: 10.3 }),
    pair('0056', { A: 10, B: 10 }, { A: 10, B: 11 }),
    pair('00878', { C: 10 }, { C: 10.3 }),
    pair('00981A', { A: 10 }, { A: 10.01 }),
  ];
  assert.deepEqual(calculateEtfCapitalResonance(rows).addedRanking.map(row => row.stockSymbol), ['A', 'B', 'C']);
});
test('incomplete or duplicate holdings cannot contribute to any calculation', () => {
  const bad = structuredClone(inputs[0]);
  bad.current.records.pop();
  assert.throws(() => calculateEtfCapitalResonance([bad, ...inputs.slice(1)]), /Incomplete/);
  const incomplete = structuredClone(inputs[0]);
  incomplete.previous.complete = false;
  assert.throws(() => calculateEtfCapitalResonance([incomplete]), /Two distinct full snapshots/);
  const duplicate = structuredClone(inputs[0]);
  duplicate.current.records[1].stockSymbol = duplicate.current.records[0].stockSymbol;
  assert.throws(() => calculateEtfCapitalResonance([duplicate]), /Incomplete/);
  assert.throws(() => calculateEtfCapitalResonance([inputs[0], inputs[0]]), /duplicate/i);
});
test('real issuer-verified canonical snapshots reconcile without a second parser', () => {
  const pairs = symbols.map(symbol => ({ previous: archived[symbol][0], current: archived[symbol][1] }));
  const result = calculateEtfCapitalResonance(pairs);
  assert.deepEqual(result.includedEtfs, symbols);
  assert.equal(result.excludedEtfs.length, 0);
  assert.equal(result.comparisonFrom, '2026-09-23');
  assert.equal(result.comparisonTo, '2026-09-24');
  for (const row of result.stocks) {
    for (const entry of row.etfs) {
      const [before, after] = archived[entry.etfSymbol];
      const canonical = compareFullHoldings(before, after).find(item => item.stockSymbol === row.stockSymbol);
      assert.deepEqual(
        [entry.previousWeight, entry.currentWeight, entry.weightChange, entry.changeType],
        [canonical.previousWeight, canonical.currentWeight, canonical.weightChange, canonical.changeType],
      );
      assert.equal(entry.previousDate, before.disclosureDate);
      assert.equal(entry.currentDate, after.disclosureDate);
    }
  }
});
