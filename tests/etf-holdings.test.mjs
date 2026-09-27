import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const { parseFullHoldings, parseYuantaFullHoldings, yuantaDailyUrl, compareFullHoldings, ETF_SOURCES } = await import('../lib/etf-holdings.ts');
const { cathayUrl, parseCathayFullHoldings } = await import('../lib/cathay-holdings.ts');
test('00878: official Cathay stock API and Excel independently certify 29 stocks', () => {
  const fixture = file => fs.readFileSync(new URL(`./fixtures/etf/${file}`, import.meta.url));
  const stocks = JSON.parse(fixture('cathay-00878-20260924.json'));
  const assets = JSON.parse(fixture('cathay-00878-assets-20260924.json'));
  const excel = fixture('cathay-00878-20260924.xlsx');
  const snapshot = parseCathayFullHoldings(stocks, assets, excel);
  assert.equal(snapshot.disclosureDate, '2026-09-24');
  assert.equal(snapshot.expectedCount, 29);
  assert.equal(snapshot.records.length, 29);
  assert.equal(new Set(snapshot.records.map(r => r.stockSymbol)).size, 29);
  assert(Math.abs(snapshot.records.reduce((sum, r) => sum + r.weight, 0) - 97.33) < 1e-6);
  assert(snapshot.records.every(r => Number.isSafeInteger(r.shares) && r.shares > 0));
  assert.equal(new URL(cathayUrl('GetETFDetailStockList', '2026-09-24')).searchParams.get('FundCode'), 'CN');
  assert.equal(new URL(cathayUrl('DownloadETFWeightExcel', '2026-09-24')).searchParams.get('SearchDate'), '2026-09-24');
  assert.throws(() => parseCathayFullHoldings({ ...stocks, result: stocks.result.slice(0, 10) }, assets, excel), /Incomplete/);
  assert.throws(() => parseCathayFullHoldings({ ...stocks, result: [stocks.result[0], ...stocks.result.slice(0, 28)] }, assets, excel), /Incomplete/);
  assert.throws(() => parseCathayFullHoldings(stocks, { ...assets, result: { ...assets.result, preDate: '2026/09/23' } }, excel), /date disagrees/);
});
for (const symbol of ['00981A']) {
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
for (const symbol of ['0050', '0056']) {
  test(`${symbol}: two complete official Yuanta dates and guarded changes`, () => {
    const read = date => JSON.parse(fs.readFileSync(new URL(`./fixtures/etf/yuanta-${symbol}-${date}.json`, import.meta.url), 'utf8'));
    const before = read('20260923'), after = read('20260924');
    const previous = parseYuantaFullHoldings(before, symbol), current = parseYuantaFullHoldings(after, symbol);
    assert.equal(previous.disclosureDate, '2026-09-23');
    assert.equal(current.disclosureDate, '2026-09-24');
    assert.equal(previous.expectedCount, 50);
    assert.equal(current.expectedCount, 50);
    assert.equal(new Set(previous.records.map(r => r.stockSymbol)).size, 50);
    assert.equal(new Set(current.records.map(r => r.stockSymbol)).size, 50);
    const changes = compareFullHoldings(previous, current);
    const counts = changes.reduce((result, row) => (result[row.changeType]++, result), { new: 0, added: 0, reduced: 0, unchanged: 0, removed: 0 });
    assert.deepEqual(counts, symbol === '0050'
      ? { new: 0, added: 20, reduced: 12, unchanged: 18, removed: 0 }
      : { new: 0, added: 11, reduced: 22, unchanged: 17, removed: 0 });
    assert(yuantaDailyUrl(symbol, '20260923').includes('ndate=20260923'));
    const partial = structuredClone(after);
    partial.FundWeights.StockWeights.pop();
    assert.throws(() => parseYuantaFullHoldings(partial, symbol), /Incomplete/);
    const duplicated = structuredClone(after);
    duplicated.FundWeights.StockWeights[1].code = duplicated.FundWeights.StockWeights[0].code;
    assert.throws(() => parseYuantaFullHoldings(duplicated, symbol), /Incomplete/);
    const wrongTotal = structuredClone(after);
    wrongTotal.FundWeights.Summary.stkvalues = 1;
    assert.throws(() => parseYuantaFullHoldings(wrongTotal, symbol), /asset total/);
    const emptyDay = structuredClone(after);
    emptyDay.FundWeights.StockWeights = [];
    assert.throws(() => parseYuantaFullHoldings(emptyDay, symbol), /Incomplete official full holdings: 0\/50/);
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
test('unverified fund never constructs a guessed third-party route', () => {
  assert.equal(ETF_SOURCES['0056'].adapter, 'yuanta-full');
  assert.equal(ETF_SOURCES['00878'].adapter, 'cathay-full');
});
