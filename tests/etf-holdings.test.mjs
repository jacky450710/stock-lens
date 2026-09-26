import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const { parseFullHoldings, compareFullHoldings, ETF_SOURCES } = await import('../lib/etf-holdings.ts');
for (const symbol of ['0050', '00981A']) {
  test(`${symbol}: complete captured 50-stock table including unchanged rows`, () => {
    const html = fs.readFileSync(new URL(`./fixtures/etf/${symbol}.html`, import.meta.url), 'utf8');
    const snapshot = parseFullHoldings(html, symbol);
    assert.equal(snapshot.records.length, 50);
    assert.equal(snapshot.disclosureDate, '2026-09-23');
    assert(snapshot.records.some(r => r.shareChange === 0));
    assert.equal(new Set(snapshot.records.map(r => r.stockSymbol)).size, 50);
    assert.throws(() => parseFullHoldings(html.replace(/<tr\b[^>]*>/, ''), symbol), /Incomplete/);
    assert.throws(() => compareFullHoldings(snapshot, snapshot), /distinct/);
  });
}
test('partial changes cannot pass as complete holdings', () => {
  assert.throws(() => parseFullHoldings('<tr data-id="2330" data-delta="9000"></tr>', '00981A'));
});
test('weight changes use two full dates, include exits and entries', () => {
  const row = (stockSymbol, weight) => ({ stockSymbol, weight });
  const previous = { etfSymbol: '0050', disclosureDate: '2026-09-22', complete: true, expectedCount: 2, records: [row('2330', 50), row('2308', 10)] };
  const current = { ...previous, disclosureDate: '2026-09-23', records: [row('2330', 51), row('2317', 9)] };
  assert.deepEqual(compareFullHoldings(previous, current).map(r => [r.stockSymbol, r.weightChange, r.changeType]), [['2330', 1, 'added'], ['2308', -10, 'removed'], ['2317', 9, 'new']]);
  assert.throws(() => compareFullHoldings({ ...previous, complete: false }, current));
  assert.throws(() => compareFullHoldings({ ...previous, expectedCount: 3 }, current), /Incomplete/);
  assert.throws(() => compareFullHoldings({ ...previous, records: [row('2330', 50), row('2330', 50)] }, current), /Incomplete/);
});
test('unverified funds never construct guessed third-party routes', () => {
  assert.equal(ETF_SOURCES['0056'].holdings, null);
  assert.equal(ETF_SOURCES['00878'].holdings, null);
});
