import { test } from 'node:test';
import assert from 'node:assert/strict';
import archived from '../lib/etf-verified-snapshots.json' with { type: 'json' };
import { ETF_SOURCES, compareFullHoldings } from '../lib/etf-holdings.ts';
import { loadTS } from './load-ts.mjs';
const { getEtfFlow, peekEtfFlow } = await loadTS('lib/etf-client-cache.ts');

function canonical(symbol) {
  const [previous, current] = archived[symbol];
  const fund = ETF_SOURCES[symbol];
  return {
    status: 'READY', complete: true, changeStatus: 'READY',
    fund: { id: symbol, name: fund.name, issuer: fund.issuer, type: fund.type, source: fund.basic },
    disclosureDate: current.disclosureDate, previousDisclosureDate: previous.disclosureDate,
    expectedCount: current.expectedCount, previousExpectedCount: previous.expectedCount,
    weightTotal: current.records.reduce((sum, row) => sum + row.weight, 0),
    holdings: current.records, previousHoldings: previous.records,
    weightChanges: compareFullHoldings(previous, current), method: '',
  };
}

test('ETF holdings and resonance dedupe in-flight reads and return cached complete pairs on remount', async () => {
  const originalFetch = globalThis.fetch;
  const counts = new Map();
  globalThis.fetch = async input => {
    const symbol = new URL(input, 'https://example.test').searchParams.get('symbol');
    counts.set(symbol, (counts.get(symbol) || 0) + 1);
    return { ok: true, json: async () => canonical(symbol) };
  };
  try {
    const symbols = ['0050', '0056', '00878', '00981A'];
    const [holding, resonance] = await Promise.all([
      getEtfFlow('0050'), Promise.all(symbols.map(symbol => getEtfFlow(symbol))),
    ]);
    assert.equal(holding, resonance[0]);
    assert.deepEqual(symbols.map(symbol => counts.get(symbol)), [1, 1, 1, 1]);
    assert.equal(peekEtfFlow('0050'), holding);
    await Promise.all(symbols.map(symbol => getEtfFlow(symbol)));
    assert.deepEqual(symbols.map(symbol => counts.get(symbol)), [1, 1, 1, 1]);
  } finally { globalThis.fetch = originalFetch; }
});
