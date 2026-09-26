# Yuanta ETF full holdings history — 2026-09-27

Baseline: `checkpoint/etf-holdings-repair-20260923` at `61d9dbc6e69f637cd782a2702b3b4a5558d9bd2f`. Scope: 0050/0056 ETF Data Layer only. No UI, Build or Site deployment.

## Root cause and official route

The ratio page calls `PCF/Daily` with only `ticker`, so its serialized `StockWeights` contains the latest date. Yuanta's separate official PCF page (`https://www.yuantaetfs.com/tradeInfo/pcf/0050` or `/0056`) has a date picker. Its site bundle `16ac6fa408d96a430099.js` passes `{ticker: product, ndate: YYYYMMDD}` to `PCF/Daily` through `/api/bridge` after reading the page's `navDate` query. The Excel control calls client-side `downloadCSV()` on the loaded PCF data; it is not a separate historical holdings endpoint. `ETFPCF/PCFRatio` supplies a PCF template, not the historical stock weights.

Issuer request, HTTP GET:

`https://etfapi.yuantaetfs.com/ectranslation/api/bridge?APIType=ETFAPI&CompanyName=YUANTAFUNDS&PageName=%2FtradeInfo%2Fpcf%2F0050&DeviceId=null&FuncId=PCF%2FDaily&AppName=ETF&Device=3&Platform=ETF&ticker=0050&ndate=20260923`

Use `0056` in both `PageName` and `ticker` for 0056. Current uses `ndate=` (empty); previous uses `ndate=20260923`. This is the site's actual `PCF/Daily` schema; it was not inferred from a search snippet.

| Symbol | Request | HTTP | `PCF.trandate` | `StockWeights` | Unique stock symbols | Independent `InKind.FundComposition` symbols | Weights sum | `Summary.stkvalues/fundsize` |
| --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 0050 | `ndate=20260924` | 200 | 20260924 | 50 | 50 | 50, same symbol set | 99.71% | 99.72% |
| 0050 | `ndate=20260923` | 200 | 20260923 | 50 | 50 | 50, same symbol set | 99.66% | 99.70% |
| 0056 | `ndate=20260924` | 200 | 20260924 | 50 | 50 | 50, same symbol set | 98.36% | 98.35% |
| 0056 | `ndate=20260923` | 200 | 20260923 | 50 | 50 | 50, same symbol set | 98.34% | 98.34% |

The current `ndate=` endpoint was also tested for both funds: HTTP 200, `trandate=20260924`, 50 records each. As a negative control, `0050&ndate=20260926` returned HTTP 200 and an apparent 20260926 PCF with **zero** `StockWeights`, despite a 50-stock in-kind basket; the completeness guard rejects that response. This matters because HTTP 200 and a date alone do not establish full holdings.

The adapter uses the issuer's complete `StockWeights` array for actual shares and weights. `InKind.FundComposition` serves only as an independent expected count and symbol-set check; its basket quantities are **not** substituted for holding shares. The stock weight total must agree with the issuer's stock assets divided by fund size within row-rounding tolerance. Duplicates, missing symbols, invalid weights, partial previews and zero-stock non-trading responses fail closed.

## Two-date changes

| Symbol | new | added | reduced | unchanged | removed | Status |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| 0050 | 0 | 20 | 12 | 18 | 0 | PASS |
| 0056 | 0 | 11 | 22 | 17 | 0 | PASS |

`previousWeight`, `currentWeight` and `weightChange` come solely from the two validated issuer snapshots. The comparison reports percentage-point weight differences and does not describe them as executed trades. Dates without full weights remain unavailable; no partial response becomes a complete snapshot.

Targeted command: `node --experimental-strip-types --test tests/etf-holdings.test.mjs` — **6/6 PASS**. The four compact JSON fixtures retain the official PCF date, stock shares/weights, stock asset summary and in-kind stock identifiers; no holding was synthesized. No Build. No Site deployment.
