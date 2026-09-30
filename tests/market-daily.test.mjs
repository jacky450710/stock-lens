import test from "node:test";
import assert from "node:assert/strict";
import { loadTS } from "./load-ts.mjs";

const { parseTpexDaily, parseTpexDatedDaily, parseTpexOfficialCsv, parseTpexOfficialHtml, parseTwseMiIndex } = await loadTS("lib/market-daily.ts");

test('TPEx HTML and dataset CSV require their own report date', () => {
  const columns='代號,名稱,收盤,漲跌,開盤,最高,最低,成交股數,成交金額(元),成交筆數';
  const csv=`上櫃股票每日收盤行情\n資料日期:115/09/30\n${columns}\n3105,穩懋,100,-1.5,102,103,99,"1,000","101,000",100`;
  const html=`<h2>資料日期:115/09/30</h2><table><tr>${columns.split(',').map(v=>`<th>${v}</th>`).join('')}</tr><tr>${['3105','穩懋','100','-1.5','102','103','99','1,000','101,000','100'].map(v=>`<td>${v}</td>`).join('')}</tr></table>`;
  for (const rows of [parseTpexOfficialCsv(csv),parseTpexOfficialHtml(html)]) {
    assert.equal(rows.length,1);
    assert.deepEqual([rows[0].symbol,rows[0].tradeDate,rows[0].close,rows[0].turnoverValue],['3105','2026-09-30',100,101000]);
  }
  assert.deepEqual(parseTpexOfficialCsv(csv.replace('資料日期:115/09/30','無日期')),[]);
  assert.deepEqual(parseTpexOfficialHtml(html.replace('資料日期:115/09/30','無日期')),[]);
});

test("government TPEx CSV keeps response date, quoted amounts and canonical OHLC", () => {
  const header='資料日期,代號,名稱,收盤,漲跌,開盤,最高,最低,成交股數,成交金額,成交筆數';
  const body=[header,'115/09/30,3105,穩懋,100,-1.5,102,103,99,"1,000","101,000",100',
    '115/09/30,3260,威剛,105,+2,103,106,102,"2,000","210,000",200'].join('\r\n');
  const parsed=parseTpexOfficialCsv(body);
  assert.equal(parsed.length,2);
  assert.deepEqual([parsed[0].tradeDate,parsed[0].close,parsed[0].previousClose,parsed[0].turnoverValue],
    ['2026-09-30',100,101.5,101000]);
  assert.equal(parsed[1].changePercent,2/103*100);
  assert.deepEqual(parseTpexOfficialCsv(body.replaceAll('115/09/30,','115/09/29,')).map(r=>r.tradeDate),
    ['2026-09-29','2026-09-29']);
  assert.deepEqual(parseTpexOfficialCsv(body.replaceAll('115/09/30,',',')),[]);
  assert.equal(parseTpexOfficialCsv(body.replaceAll('成交金額,','成交金額(元),')).length,2);
});
const { canonicalMarketRecord } = await loadTS("lib/canonical-market.ts");

const fields = [
  "證券名稱",
  "成交金額",
  "證券代號",
  "最低價",
  "漲跌價差",
  "收盤價",
  "成交股數",
  "最高價",
  "漲跌(+/-)",
  "開盤價",
];
const row = (name, turnover, symbol, low, change, close, volume, high, sign, open) =>
  [name, turnover, symbol, low, change, close, volume, high, sign, open];

test("TWSE MI_INDEX field-name parser reproduces 2026-09-09 2344 and 7769", () => {
  const parsed = parseTwseMiIndex(
    {
      tables: [
        {
          fields,
          data: [
            row("華邦電", "25,852,422,381", "2344", "180.5", "5", "183", "140,400,625", "190.5", "-", "190.5"),
            row("鴻勁", "6,919,450,136", "7769", "6655", "250", "6720", "1,004,541", "7150", "-", "7100"),
          ],
        },
      ],
    },
    "20260909",
  );
  const winbond = parsed.find((x) => x.symbol === "2344");
  const hon = parsed.find((x) => x.symbol === "7769");
  assert.deepEqual(
    [winbond.close, winbond.previousClose, winbond.change],
    [183, 188, -5],
  );
  assert.ok(Math.abs(winbond.changePercent + 2.659574) < 0.0001);
  assert.deepEqual([hon.close, hon.previousClose, hon.change], [6720, 6970, -250]);
  assert.ok(Math.abs(hon.changePercent + 3.586801) < 0.0001);
});

test("100 TWSE and TPEx records remain joined by symbol rather than array index", () => {
  const data = Array.from({ length: 50 }, (_, i) => {
    const symbol = String(2000 + i);
    const close = 100 + i;
    return row(`股票${i}`, String(1e8 + i), symbol, close - 2, "1", close, String(1e6 + i), close + 2, "+", close - 1);
  }).reverse();
  const twse = parseTwseMiIndex({ tables: [{ fields, data }] }, "20260909");
  const tpex = parseTpexDaily(
    Array.from({ length: 50 }, (_, i) => ({
      Date: "1150909",
      SecuritiesCompanyCode: String(3000 + i),
      CompanyName: `櫃買${i}`,
      Close: String(200 + i),
      Change: i % 2 ? "+2" : "-2",
      Open: String(199 + i),
      High: String(203 + i),
      Low: String(197 + i),
      TradingShares: String(2e6 + i),
      TransactionAmount: String(2e8 + i),
    })).reverse(),
  );
  const parsed = new Map([...twse, ...tpex].map((record) => [record.symbol, record]));
  assert.equal(parsed.size, 100);
  for (let i = 0; i < 50; i++) {
    const symbol = String(2000 + i);
    const record = parsed.get(symbol);
    assert.equal(record.symbol, symbol);
    assert.equal(record.close, 100 + i);
    assert.equal(record.previousClose, 99 + i);
  }
  for (let i = 0; i < 50; i++) {
    const symbol = String(3000 + i);
    const record = parsed.get(symbol);
    assert.equal(record.symbol, symbol);
    assert.equal(record.close, 200 + i);
    assert.equal(record.previousClose, i % 2 ? 198 + i : 202 + i);
    assert.equal(record.tradeDate, "2026-09-09");
  }
});

test("dated TPEx official response preserves its own date, signed change and turnover", () => {
  const payload = { reportDate: "115/09/29", aaData: [
    ["3105", "穩懋", "100.00", "-1.50", "102.00", "103.00", "99.00", "101", "1,000", "101,000"],
    ["3260", "威剛", "105.00", "+2.00", "103", "106", "102", "104", "2,000", "210,000"],
    ["006201", "ETF", "15", "+1", "14", "15", "14", "14", "10", "150"],
  ] };
  const rows = parseTpexDatedDaily(payload);
  assert.equal(rows.length, 2);
  assert.deepEqual([rows[0].tradeDate, rows[0].close, rows[0].previousClose, rows[0].turnoverValue],
    ["2026-09-29", 100, 101.5, 101000]);
  assert.equal(rows[1].changePercent, (2 / 103) * 100);
  assert.deepEqual(parseTpexDatedDaily({ aaData: payload.aaData }), []);
});

test("raw parser, canonical snapshot, heatmap and stock card preserve 2344/7769 values", () => {
  const raw = {
    tables: [{
      fields,
      data: [
        row("華邦電", "25,852,422,381", "2344", "180.5", "5", "183", "140,400,625", "190.5", "-", "190.5"),
        row("鴻勁", "6,919,450,136", "7769", "6655", "250", "6720", "1,004,541", "7150", "-", "7100"),
      ],
    }],
  };
  for (const parsed of parseTwseMiIndex(raw, "20260909")) {
    const canonical = canonicalMarketRecord(
      {
        ...parsed,
        market: "上市",
        fetchedAt: "2026-09-09T11:30:00.000Z",
      },
      { symbol: parsed.symbol, tradeDate: "2026-09-09" },
    );
    assert.equal(canonical.status, "valid");
    const heatmap = {
      close: canonical.close,
      changePercent: canonical.changePercent,
      turnoverValue: canonical.turnoverValue,
    };
    const stockCard = {
      price: canonical.close,
      previous: canonical.previousClose,
      changePercent: canonical.changePercent,
    };
    assert.equal(heatmap.close, parsed.close);
    assert.equal(heatmap.turnoverValue, parsed.turnoverValue);
    assert.equal(stockCard.price, parsed.close);
    assert.equal(stockCard.previous, parsed.previousClose);
    assert.equal(stockCard.changePercent, heatmap.changePercent);
  }
});
