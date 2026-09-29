import { test } from 'node:test';
import assert from 'node:assert/strict';
import archived from '../../../lib/etf-verified-snapshots.json' with { type: 'json' };
import { ETF_SOURCES, compareFullHoldings } from '../lib/etf-holdings.ts';
import { calculateEtfCapitalResonance } from '../lib/etf-resonance.ts';
import { resonanceCards, resonanceFromCanonicalResponses } from '../lib/etf-resonance-view.ts';

function canonicalResponses() {
  return Object.entries(archived).map(([id, [previous, current]]) => ({
    status: 'READY', complete: true, changeStatus: 'READY',
    fund: { id, name: ETF_SOURCES[id].name, issuer: ETF_SOURCES[id].issuer, type: ETF_SOURCES[id].type, source: ETF_SOURCES[id].basic },
    disclosureDate: current.disclosureDate, previousDisclosureDate: previous.disclosureDate,
    expectedCount: current.expectedCount, previousExpectedCount: previous.expectedCount,
    holdings: current.records, previousHoldings: previous.records, weightChanges: compareFullHoldings(previous, current),
  }));
}
test('four real ETF responses preserve the canonical ranks and row values', () => {
  const responses = canonicalResponses();
  const actual = resonanceFromCanonicalResponses(responses);
  const expected = calculateEtfCapitalResonance(Object.values(archived).map(([previous, current]) => ({ previous, current })));
  assert.deepEqual(actual, expected);
  assert.strictEqual(resonanceCards(actual, 'added'), actual.addedRanking);
  assert.strictEqual(resonanceCards(actual, 'reduced'), actual.reducedRanking);
  const rows = new Map(resonanceCards(actual, 'all').map(row => [row.stockSymbol, row]));
  assert.equal(rows.get('2454').resonanceDirection, 'added');
  assert.equal(rows.get('2454').addedEtfCount, 4);
  assert.deepEqual(rows.get('2454').etfs.map(item => [item.etfSymbol, item.previousWeight, item.currentWeight, item.weightChange, item.changeType]), [
    ['0050', 7.03, 7.2, 0.17, 'added'], ['0056', 1.54, 1.57, 0.03, 'added'],
    ['00878', 4.04, 4.14, 0.1, 'added'], ['00981A', 9.18, 9.26, 0.08, 'added'],
  ]);
  assert.equal(rows.get('2303').resonanceDirection, 'reduced');
  assert.equal(rows.get('2303').reducedEtfCount, 4);
  assert.equal(rows.get('2345').resonanceDirection, 'mixed');
  assert.equal(rows.get('2345').etfs.find(item => item.etfSymbol === '0050').weightChange, 0.01);
  assert.equal(rows.get('2345').etfs.find(item => item.etfSymbol === '00981A').weightChange, -0.08);
  assert.deepEqual(rows.get('2308').activePassiveResonance, { matched: true, direction: 'added' });
  assert(resonanceCards(actual, 'activePassive').every(row => row.activePassiveResonance.matched));
});
test('partial holdings stop resonance, while each complete ETF keeps its own dates', () => {
  const responses = canonicalResponses();
  responses[0].previousHoldings = responses[0].previousHoldings.slice(1);
  assert.throws(() => resonanceFromCanonicalResponses(responses), /Incomplete/);
  const incompatible = canonicalResponses();
  incompatible[0] = { ...incompatible[0], disclosureDate: '2026-09-25',
    holdings: incompatible[0].holdings.map(row => ({ ...row, disclosureDate: '2026-09-25' })) };
  const independentlyDated = resonanceFromCanonicalResponses(incompatible);
  assert.equal(independentlyDated.includedEtfs.length,4);
  assert.equal(independentlyDated.excludedEtfs.length,0);
  assert.equal(independentlyDated.comparisonTo,'2026-09-25');
  const holding = independentlyDated.stocks.find(row => row.stockSymbol === '2454').etfs.find(row => row.etfSymbol === '0050');
  assert.equal(holding.previousDate,'2026-09-23');
  assert.equal(holding.currentDate,'2026-09-25');
  const missing = canonicalResponses();
  missing[0].changeStatus = 'DATA_UNAVAILABLE';
  assert.throws(() => resonanceFromCanonicalResponses(missing), /Incomplete/);
});
