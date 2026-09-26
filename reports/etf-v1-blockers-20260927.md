# ETF V1 data layer continuation — 2026-09-27 (Taipei)

Branch baseline: `checkpoint/etf-holdings-repair-20260923` at `7737c7e808dd972d1214b2b0553f0303986ef89b`. `main` is an older deployed checkpoint, while later Sites branches are frozen for this task. The GitHub ETF branch did not include the previous conversation's Yuanta official adapter; its 0050 and 00981A mappings still point to JoJoRadar. No ETF source mapping is promoted without a reproducible parser and completeness proof.

| Symbol | Official current source observation | Current count | Previous count | Weight change | Data-layer acceptance |
| --- | --- | ---: | --- | --- | --- |
| 0050 | Yuanta `https://www.yuantaetfs.com/product/detail/0050/ratio` HTTP 200; dated 2026/09/24; Nuxt `StockWeights` has 50 entries; initial HTML table has 5 preview rows | 50 observed, official | BLOCKED | BLOCKED | BLOCKED: official adapter and prior full snapshot not in GitHub checkpoint |
| 0056 | Yuanta `https://www.yuantaetfs.com/product/detail/0056/ratio` HTTP 200; dated 2026/09/24; Nuxt `StockWeights` has 50 entries; initial HTML table has 5 preview rows | 50 observed, official | BLOCKED | BLOCKED | BLOCKED: official adapter and prior full snapshot not in GitHub checkpoint |
| 00878 | Cathay `https://www.cathaysite.com.tw/ETF/detail/ECN` HTTP 200; select latest available trading date 2026/09/24 and expand 查看全部 to see 29 stock rows with shares and weights | 29 visible, completeness unverified | outside scope | unavailable | BLOCKED: no reproducible complete API response / expected count |
| 00981A | Uni-President `https://www.ezmoney.com.tw/ETF/Fund/Info?fundCode=49YTW` displayed the 2026/09/24 基金投資組合 table with 50 stock rows, shares and weights; rounded stock weights sum 97.02%, compared with stock asset 97.04% | 50 visible, official | outside scope | unavailable | BLOCKED: official server retrieval/parser not yet integrated or verified; nine changes remain partial |

## Blocker evidence and next breakthrough

### 0050 previous full holdings
- Official source: Yuanta ratio page above. Route tried: current `/product/detail/0050/ratio`, HTTP 200, disclosure date 2026/09/24; source uses `StockWeights` for current holdings. Site bundle calls `PCF/Daily` with `{ticker: product}` through `/api/bridge` and `ETFPCF/PCFRatio`; no historical date request or response was validated. Current page has an Excel export control, with no proven history selector.
- Blocking reason: no official complete snapshot dated before 2026/09/24. A change feed or five-row preview cannot prove previous completeness.
- Next possible breakthrough: inspect the issuer's actual PCF/Daily request schema and historical export response for a date argument; verify every row, disclosure date, uniqueness and issuer expected count before wiring comparison.

### 0056 previous full holdings
- Official source: Yuanta `/product/detail/0056/ratio`, HTTP 200, current 2026/09/24; same `PCF/Daily` issuer route observed in shared site bundle, but historical date response remains unverified.
- Blocking reason and next breakthrough: same as 0050, using ticker 0056. Do not infer the previous date from the current page.

### 00878 current full holdings
- Official source: Cathay detail page above, HTTP 200. Route tried: `https://cwapi.cathaysite.com.tw/api/ETF/GetETFDetailStockList?fundCode=88090913&date=2026-09-24`, HTTP 200 with `{"result":null,"returnCode":"4005","success":false,"returnMessage":"查無資料"}`. Earlier `fundCode=ECN` attempt returned the same 4005. Neither identifier is validated as the API key. The rendered 29 rows do not by themselves establish a complete expected count.
- Next possible breakthrough: capture the exact parameters used by the site's 持股權重 tab or its Excel export, then compare the full response and date to the displayed list and stock asset total.

### 00981A current full holdings
- Official source: Uni-President detail page above, visible 50-row stock table, HTTP 200 in browser. Direct server `curl -L` returned HTTP 302 followed by a timeout, so a stable official server response and parser were not verified in this environment. The download choices shown on the page were prospectus, summary prospectus, monthly report and cash creation/redemption form, not a verified daily full-holdings file.
- Next possible breakthrough: resolve the official redirect and retrieve the 50-row stock table or a full official file from server-side code, then feed all rows through the existing completeness guard. Do not substitute the nine-row change feed.

## Guard and test

Comparison now requires `expectedCount` to equal the unique full record count on both dates and returns `new`, `added`, `reduced`, `unchanged`, `removed`. It rejects a fabricated `complete: true` snapshot with fewer rows or duplicate symbols. Absent positions are treated as zero only after both full snapshots pass the guard. No live weight changes are emitted.

Targeted: `node --experimental-strip-types --test tests/etf-holdings.test.mjs` — 5/5 PASS. No site deployment.
