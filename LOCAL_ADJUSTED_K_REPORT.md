# Local Adjusted K — production blocker fix

Base: `ea35b69eb97032fa6970852dc1f6b272797dd30e`.

## Evidence and failure boundary

The previous history builder first requested external adjusted prices and prepared data only on a history request. Its history key contained the stock fetch timestamp and its ready data expired after five minutes. It did not retain an independently verified corporate-action ledger. A provider outage could therefore turn a previously usable adjusted series into unavailable again.

The specific failure stage on the current hosted Site cannot be established from its generic UI message. No current production response/logs or complete URL were provided. This report does **not** label workspace transport failures as hosted production failures. The new API exposes safe structured diagnostics so the production substage can be checked: raw sources/count, corporate-action sources/count/revision/coverage, calculation status, cache HIT/MISS, fallback, failure stage, retry and per-family attempts. Unknown action count is null rather than a false zero. Provider error bodies and credentials are not included.

## Implemented behavior

Raw OHLC remains native. The latest valid trading day's OHLC stays unchanged. For each earlier bar, multiply the official after-reference/before-reference ratios for actions after that bar and up to the latest day. Apply the same factor to all four OHLC prices; retain native volume and turnover. Event families cover dividends/rights, capital reductions, ETF splits/consolidations and face-value changes. An event's theoretical reference price is not the next traded close; normal trading gaps may remain.

The production adjusted history path no longer calls FinMind TaiwanStockPriceAdj or Yahoo adjusted-close APIs. TWSE reference reports have priority for listed stocks. Each family can independently use FinMind reference prices when its TWSE report fails. TPEx uses FinMind reference families. Split and face-value datasets are global requests, filtered and validated by symbol afterward. All four families and the requested raw date interval must be verified; a timeout or missing family cannot create a fabricated no-action ledger.

Persist independent `corporate-actions-v1:<symbol>` and `history-v6-local:<symbol>` snapshots using the existing D1 schema and atomic chunk storage. Revision hashes depend on financial content/event factors, not `fetchedAt`. Read history solely from D1; the Worker prepares it through `waitUntil` when raw stock data first arrives or a history read finds it pending. A stock screen preloads history before a mode click. While pending, raw K and its technical indicators remain visible with the explicit initialization message. Successful prepared history survives reload/provider outages without a five-minute expiry.

A new raw date extends verified action coverage, then appends the unchanged-factor bar; changed actions recompute only the affected historical prefix. A native correction recomputes only changed bars. Incorrect dates, corrupted OHLC/factors, symbol mismatches and missing coverage invalidate adjusted output. A temporary refresh failure retains a previously verified series only if its raw financial generation and action coverage are still valid. New dates without verified action coverage stay on raw K.

Preparation uses a separate per-stock D1 lease plus in-process dedup, finally releases the lease, and records retryable status with 30-second backoff. TWSE year proofs are persisted for resumable initialization. Six-hour checks reconcile the recent 30-day action tail; explicit retry/force reconciles the entire covered range. No new schedule, schema migration, auth changes, Bubble, Market Flow, TPEx market pipeline or production settings were introduced.

## Changed files

- `sites-source/lib/corporate-action-ledger.ts` — reference-source selection, coverage proofs, revisions, safe diagnostics and independent persisted ledger.
- `sites-source/lib/history-view.ts` — local incremental calculation, validated durable prepared series, read-only cache reader, dedup/retry job and legacy migration.
- `sites-source/app/api/stock/route.ts` — D1-only history response and background preparation entry point.
- `sites-source/worker/index.ts` — background prewarm via the existing execution context.
- `sites-source/app/page.tsx` — preload, pending status reads and retain raw chart/indicators during initialization.
- Focused tests/fixtures helper and `scripts/verify-technical-browser.mjs` — changed the previous synchronous-fetch assertions to the new read/background contract while preserving numerical corporate-action and indicator checks.

## Verification

- New production-style regression: **18/18 PASS**.
- Related adjusted-K/technical regressions: **44/44 PASS**, **62/62 total**.
- Cases include all external adjusted-price providers unavailable, raw available, official corporate references available, five captured stocks, mixed per-family providers, incomplete actions, empty raw, D1 cache hit, content/revision invalidation, new date with verified coverage extension, append/prefix reuse, native corrections, dedup/lease release, persistence failure retaining the previous pointer, corrupt-cache rejection and safe diagnostics.
- Real captured cases: 2330 dividend, 2409 capital reduction, 0050 4:1 split, 2317 no-action control, 6488 TPEx dividends; captured 4763 face-value report and reverse-ratio calculation regression. These are deterministic replays of captured prices/reference events, not fresh production fetch claims.
- Latest OHLC and native volume remain correct for all cases. Event cases have different historical OHLC; 2317 correctly remains identical. Day/week/month aggregation uses the selected series. MA/KD/MACD reflect selected prices when the aggregation has sufficient history; a one-month fixture cannot create a meaningful multi-month MACD difference.
- Actual stock page in **Chromium 390×844 + built production Worker + real local D1: PASS**. Raw indicators remain populated during provider outage, retry computes locally, touch tooltip matches four selected-mode OHLC, latest close remains unchanged, week/month switch works, same-date correction rebuilds, reload works with all upstream offline, one stable prepared snapshot and zero external adjusted-price requests.
- `npm run build`: **PASS**. Only the requested technical/K regressions ran; unrelated full tests were not rerun.

## Live/runtime limitations

Three bounded TWSE action-report requests returned HTTP 503/non-JSON from this managed workspace. FinMind/Yahoo/TPEx/hosted Site direct checks are restricted by its network policy. All four FinMind dataset names/scopes were confirmed from the provider SDK, without guessing credentials. Live corporate-action initialization and the original hosted API failure substage remain to verify in the Site runtime. If no reliable complete action history is accessible and no verified ledger covers the raw dates, raw K stays usable and adjusted K is explicitly retryable; prices are never invented.

No Deploy/Publish or Site operations occurred. The private repository and complete source ZIP preserve this fix. Exact base-to-commit patch is generated after the source commit. Version/secret-scan manifests inside the ZIP identify its immutable source commit and scan results.
