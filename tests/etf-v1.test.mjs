import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseYuantaFullHoldings, compareFullHoldings, ETF_SOURCES } from '../../../lib/etf-holdings.ts';
import { parseCathayFullHoldings } from '../../../lib/cathay-holdings.ts';
import { parseUniFullHoldings, parseUniHistoricalPcf } from '../../../lib/unipresident-holdings.ts';
import { verified, selectEtfRows, percent } from '../lib/etf-view.ts';
import archived from '../lib/etf-verified-snapshots.json' with { type: 'json' };

const fixture = file => fs.readFileSync(new URL(`../../../tests/fixtures/etf/${file}`, import.meta.url));
const issuers = {
  '0050': () => ['20260923', '20260924'].map(date => parseYuantaFullHoldings(JSON.parse(fixture(`yuanta-0050-${date}.json`)), '0050')),
  '0056': () => ['20260923', '20260924'].map(date => parseYuantaFullHoldings(JSON.parse(fixture(`yuanta-0056-${date}.json`)), '0056')),
  '00878': () => ['20260923', '20260924'].map(date => parseCathayFullHoldings(
    JSON.parse(fixture(`cathay-00878-${date}.json`)),
    JSON.parse(fixture(`cathay-00878-assets-${date}.json`)),
    fixture(`cathay-00878-${date}.xlsx`))),
  '00981A': () => [
    parseUniHistoricalPcf(JSON.parse(fixture('unipresident-00981A-pcf-20260924.json')),
      fixture('unipresident-00981A-pcf-20260924.xlsx'), '2026-09-24'),
    parseUniFullHoldings(fixture('unipresident-00981A-20260924.html').toString(),
      fixture('unipresident-00981A-20260924.xlsx')),
  ],
};
function response(symbol, previous, current) {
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
for (const [symbol, snapshots] of Object.entries(issuers)) {
  test(`${symbol}: three UI samples match the canonical two-date comparison`, () => {
    const [previous, current] = snapshots();
    const data = response(symbol, previous, current);
    assert.deepEqual(archived[symbol].map(s => s.records.map(row => [row.stockSymbol, row.weight])),
      [previous, current].map(s => s.records.map(row => [row.stockSymbol, row.weight])));
    assert(verified(data));
    assert.equal(data.fund.name, ETF_SOURCES[symbol].name);
    assert.equal(data.fund.type, symbol === '00981A' ? 'active' : 'passive');
    assert.equal(data.disclosureDate, '2026-09-24');
    assert.equal(data.previousDisclosureDate, '2026-09-23');
    assert.equal(selectEtfRows(data, 'all').length, current.expectedCount);
    const rows = selectEtfRows(data, 'all');
    assert(rows.every((row, i) => !i || rows[i - 1].currentWeight >= row.currentWeight));
    for (const row of rows.slice(0, 3)) {
      const officialCurrent = current.records.find(item => item.stockSymbol === row.stockSymbol);
      const officialPrevious = previous.records.find(item => item.stockSymbol === row.stockSymbol);
      assert(officialPrevious);
      assert.equal(row.stockName, officialCurrent.stockName);
      assert.equal(percent(row.currentWeight), percent(officialCurrent.weight));
      assert.equal(percent(row.previousWeight), percent(officialPrevious.weight));
      assert.equal(row.weightChange, data.weightChanges.find(item => item.stockSymbol === row.stockSymbol).weightChange);
    }
    for (const type of ['added', 'reduced', 'new', 'removed']) {
      assert(selectEtfRows(data, type).every(row => row.changeType === type));
    }
    assert.equal(verified({ ...data, previousHoldings: previous.records.slice(0, -1) }), false);
    assert.equal(selectEtfRows({ ...data, changeStatus: 'DATA_UNAVAILABLE' }, 'added').length, 0);
  });
}
test('new and removed come only from two independently complete dates', () => {
  const [previous, current] = issuers['0050']();
  const replacement = { ...current.records[0], stockSymbol: '9999', stockName: '測試新進' };
  const changed = { ...current, records: [...current.records.slice(1), replacement] };
  const data = response('0050', previous, changed);
  assert(verified(data));
  assert.equal(selectEtfRows(data, 'new')[0].stockSymbol, '9999');
  assert.equal(selectEtfRows(data, 'removed')[0].stockSymbol, current.records[0].stockSymbol);
  assert.equal(selectEtfRows(data, 'all').length, changed.expectedCount);
});
