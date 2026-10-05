# Adjusted K fix

Base: `e1027b2480b2e07efd1478f482d187e130720714`. Scope: individual-stock historical K only. No hosted Site, deployment, production setting, market-flow, TPEx fetcher, Bubble, ranking or market refresh changes.

## Root cause and trace

`/api/stock?history=1` calls `historyView`, merges raw daily records, validates FinMind adjusted prices or falls back to Yahoo, writes a separate historical D1 snapshot, then the stock page selects `historyData.raw` or `historyData.adjusted` and `chartView` aggregates daily bars before plotting. The existing chart/memo/tooltip already uses the selected series; it was not substituting raw prices for adjusted prices.

Three source/basis issues were reproduced and fixed:

1. `validatedAdjusted` required the provider's latest adjusted/raw ratio to equal 1. A valid source-wide price basis other than 1 was rejected, although it can be normalized to the latest selected trading day. It also returned separately rounded provider OHLC rather than applying exactly one validated factor to all native OHLC.
2. Raw history retained a mixed source basis. Yahoo quote OHLC already includes splits, while FinMind `TaiwanStockPrice` is native/unadjusted. Comparing a provider's adjusted OHLC against that mixed series could fail or apply split adjustment twice. The Yahoo fallback now reverses only explicit split events to recover native prices before validation. No split is inferred from price gaps.
3. Reference-price corporate actions existed as a helper but were not used by the historical K API. Only dividend/ex-right rows were understood; capital reduction, split and par-value change reference schemas were missing. Complete event-family fallback is now connected to this API. Frontend historical state was invalidated only by symbol/date, so same-date stock corrections could keep an old generation.

The original reference ratio direction (`after / before`, applied before the event) was correct. No unsupported claim is made that the deployed provider inverted factors: live FinMind/Yahoo access is not available under this task's host allowlist.

## Definition

Use latest-trading-day anchored historical price restoration, commonly called 前復權: preserve the latest verified daily OHLC exactly and restate earlier prices on that date's basis.

- Corporate action ratio = official resumption/ex-right/ex-dividend reference price / final native close before the action. Apply to bars strictly before the effective date; multiply ratios for distinct subsequent events within the loaded period.
- Provider-adjusted daily prices: validate OHLC, symbol, unique dates, complete native-date coverage, one-factor consistency and native provider/canonical price-basis agreement; divide each adjusted/native ratio by the latest-date ratio, then apply that single normalized factor to all four canonical OHLC values.
- Dividend `after_price` is the full ex-right/ex-dividend reference; do not substitute the cash-only `reference_price` for a stock distribution.
- Future announcements do not affect the loaded latest date. Identical action references on one date are deduplicated; conflicting references fail safely instead of guessing or compounding duplicate events.
- Volume and actual turnover stay raw. Price factors are not share-count factors. Corporate actions do not overwrite raw OHLC or fabricate previous-close/change values for adjusted bars.
- Source OHLC bounds, positive finite values and latest-day anchoring are validated. Raw/adjusted arrays remain separate; weekly/monthly views aggregate their selected daily series.

## Implementation files

- `sites-source/lib/timeframes.ts`: normalization, exact factor application, validated native pairing, reference schemas, split reversal, invalid/conflicting/future factor guards, retained raw volume and generic daily metadata.
- `sites-source/lib/history-view.ts`: prefer coherent FinMind native history while retaining latest official daily OHLC; complete four-family fallback; Yahoo native/split semantics; latest-basis metadata; new `history-v4-latest-basis` cache namespace.
- `sites-source/app/page.tsx`: invalidate historical request/state on `fetchedAt` changes, including same-date corrections. Existing UI/chart layout and mode/tooltip rendering remain intact.
- `sites-source/tests/adjusted-k.test.mjs`, four captured official fixtures, `sites-source/scripts/verify-adjusted-k-browser.mjs`, verification JSON and this report.

Event fallback requires all four successful dataset responses: `TaiwanStockDividendResult`, `TaiwanStockCapitalReductionReferencePrice`, `TaiwanStockSplitPrice`, `TaiwanStockParValueChange`. Split/par-value datasets are global feeds and are requested without `data_id`, then filtered by stock ID. Any missing/invalid family prevents this path from claiming complete restoration. An independently validated Yahoo adjusted series may still be used; otherwise raw prices remain and adjusted status is unavailable/request-failed. Empty successful event feeds are accepted for no-action controls.

## Real official cases

TWSE responses were actually fetched in this task and saved as deterministic fixtures, independent of unstable live test requests:

| Security | Effective date / window | Before / reference | Verified behavior |
|---|---|---|---|
| 2330 台積電 | 2025-06-12 dividend | 1065 / 1060.49 | Earlier OHLC restored; event-day onwards unchanged |
| 2409 友達 | 2022-10-11 capital reduction | 14.70 / 15.87 | Factor above 1 allowed; native volume/latest close retained |
| 0050 元大台灣50 ETF | 2025-06-18 split | 188.65 / 47.16 | Major discontinuity restored to official reference basis |
| 2317 鴻海 | June 2025 control | No event in successful interval report | Original/adjusted prices identical |

An additional previously captured 2330 series with 2026-06-11 dividend checks the more recent action interval and preserves its latest captured 2026-09-11 close (2410). No statement here implies these historical fixture closes are today's prices.

Source endpoints: TWSE `rwd/zh/afterTrading/STOCK_DAY` (stock/month), `rwd/zh/exRight/TWT49U` (20250601–20250630), `rwd/zh/reducation/TWTAUU` (20221001–20221031), `rwd/zh/split/TWTCAU` (20250601–20250630), all with JSON responses. Fixture event schemas are normalized from the captured official fields; FinMind transport responses in API tests are deterministic fixtures, not claims of live FinMind responses. FinMind field semantics were also checked against its published `data_loader.py` and dataset reference.

## Verification

- New regression: **18/18 pass**. Related adjustment/timeframe/history suites: **32/32 pass**, zero failures. Covers real actions, no-event control, forward/back source anchoring, all-OHLC factors, cumulative/future/duplicate/conflicting events, malformed/missing/foreign-symbol rows, unchanged volume, native/Yahoo split bases, real history GET route/cache and unavailable action-family behavior.
- Production build: **PASS**, bounded `npm run build` under `sites-source/`.
- Browser/integration: **PASS**. Actual stock page and native mode handlers/CandleChart in Chromium (390×844), built production Worker's real history API, real local D1. Only unrelated market hub and out-of-scope upstream requests are isolated in the test harness. Checks source-to-response-to-chart, touch OHLC, weekly/monthly aggregation, return to raw, same-date corrections and two separate D1 history generations.
- Browser example 2025-06-02: raw O/H/L/C = 958/961/946/946; adjusted = 953.94/956.93/941.99/941.99 (display rounding). Latest selected daily close stays 1060.00.
- `git diff --check`: PASS.
- Standalone project `tsc` still reports pre-existing errors in unchanged market/UI/Cloudflare binding files. No diagnostics remain in the three changed production files. Those unrelated files were not modified; production build succeeds.

## Remaining formal-runtime checks and delivery

No hosted Site has been deployed or inspected in this task. FinMind/Yahoo domains are outside the managed allowlist; live availability, plan/authorization for the four event feeds, actual provider payload semantics and hosted chart/cache behavior still require verification after an authorized deployment. No credential value was guessed or created.

The new commit is pushed to private GitHub. The complete ZIP is exported from that exact commit (not a patch-only package), retains package/lock/config/tests/reports, adds `checkpoints/adjusted-k.patch` against the base and a version manifest, and excludes dependencies, Git metadata, generated build/cache/temp and real secrets. ZIP provenance and secrets scan results are recorded in its manifests.

Deploy / Publish: **No**.
