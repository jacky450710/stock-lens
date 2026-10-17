# Premium 60m v20 targeted diagnosis and local repair (2026-10-17 Asia/Taipei)

## Provenance gate — verified read-only before editing

- Source: `appgprj_6ac7d3e5dd448191a733e606cae4b7b2`, Stock Lens V2 – Premium Unlocked.
- Sites reports deployed **v20**, source `f04182c037d4c422892b64d8f41c095d7a3dd8ab`, deployment
  `appgdep_6ad261f0dfdc819180b4d0f781f46537`, status `succeeded`.
- The exact source commit exists in GitHub `jacky450710/stock-lens`.
- GitHub `feature/stock-lens-premium-preview` HEAD `c82ba807f1a0639678afcca0f29a40ae6e3a8027`
  is one commit ahead, changing **only** private-backup documentation/tool/tests.
  Thus all executing intraday/front-end code matches the deployed source.
- Repair branch `fix/premium-60m-v20-diagnostics` is created from that confirmed Premium HEAD,
  NOT the independent market-data-service branch, main, Locked branch or original V2.
- Sites get/list/status/log tools were read-only. No source write credential was requested,
  and no Site version was saved/deployed. Runtime settings/Secrets were not read or changed.

## Actual request path (not inferred from names)

1. `app/page.tsx:1-4` actually imports/renders `StockHome`, retaining `LockedGate`.
2. `components/stock/stock-home.tsx:90-99` activates `/api/intraday?id=<symbol>` for technical
   `hour60`, validates publication, then maps it to `intradayTechnical` and `CandleChart`.
3. Decision tab actually mounts `MidnightF1` (`stock-home.tsx`, decision panel); its request
   is `preview/midnight-f1.tsx:20-36`, through `stockQuery` (`lib/stock-client-cache.ts:26-29`).
4. `app/api/intraday/route.ts:23-44` reads the symbol-specific trusted snapshot, keeps the
   server-side membership guard, validates identity, then uses cache/cooldown/refresh.
5. In `refresh` (`route.ts:17-22`), `PREMIUM_DATA_UPSTREAM` takes precedence and uses
   `lib/fundamental-read-transport.ts:16-20` protected Source transport. Otherwise Fugle is
   attempted only if `INTRADAY_SOURCE=fugle`; Yahoo is the default and existing fallback.
6. Yahoo: one fixed `query1.finance.yahoo.com/v8/finance/chart/<id>.TW|TWO` request,
   `range=1mo&interval=5m&includePrePost=false`, 12-second signal, no multi-host retry loop.
7. `lib/intraday-candles.ts:28-44` checks provider identity/schema, then `aggregateIntraday60`
   at lines 8-26 groups real minute observations in Asia/Taipei 09:00..13:30.
8. Publication uses the existing gate and `server-snapshot` write/readback path; canonical
   data remains keyed by symbol. No daily candle substitution occurs.
9. Front-end publication validation runs before chart state. F1 calls unchanged
   `buildCdpResonance`/`hourlyIndicators`, then renders `components/stock/resonance-chart.tsx`
   and `CandleChart` only with available real-shaped observations. SSR tests exercise that renderer.

## Confirmed defects and reproduction evidence

References below distinguish baseline lines (deployed v20) from repaired locations.

| Confirmed defect | Baseline evidence | Reproduction / repair |
| --- | --- | --- |
| JSON, empty/range response and network errors masquerade as timeout | `route.ts:21` creates `intradayRetry(null,null)` and assigns it to `e.retry`, while persisting a different `validation_failed` state; `intraday-source-policy.ts:11` maps null to timeout; `route.ts:43` returns the wrong in-memory state | Five new API regression tests distinguish 403/network/JSON/empty/range. Previously all five fail; now all pass. New `intradayFailure` gives one coherent safe state for response and cooldown. |
| 403 indistinguishable from other provider failures | Baseline `route.ts:19`, `intradayRetry` only special-cases 429 | API returns `source_forbidden`, provider HTTP 403 and safe error code; backend HTTP remains 503, without confusing membership denial with provider denial. |
| Front-end discards source cause | Baseline `preview/midnight-f1.tsx:30` collapses non-member errors to the same generic text | Both active consumers now use whitelisted `intradayErrorMessage`; `stockQuery` already propagates `sourceStatus`. API JSON parse and client-validation failures get different text. No UI/layout redesign. |
| Mixed explicit timezone strings can reverse open/close | Baseline `intraday-candles.ts:18,21` stores raw strings then sorts them lexically | Inputs 09:00+08:00 (open 100) and 01:05Z (open 102) incorrectly produce open 102. Regression now produces open 100/close 103 by canonicalizing timestamps before sorting. |
| Missing Fugle key fabricates an HTTP status | Baseline `lib/fugle-60m.ts:101` reports 401 even though no HTTP occurs | Missing key now reports no HTTP result, `configuration_missing`; network failures remain `source_network_error`, never invalid-key evidence. |

The initial baseline run was **18 tests: 12 pass / 6 fail** (the five API cases and the
mixed-timezone open/close case). This is local synthetic protocol evidence, not a claim
that the mixed-timezone input caused the real Yahoo outage: Yahoo normally supplies epochs.

Additional bounded repairs: reject millisecond-offset/alignment defects, invalid epoch ranges,
wrong market/symbol and mismatched OHLCV array lengths. Preserve partial missing intervals;
do not fill zero. HTTP 422 is classified as range/symbol rejection only if the provider's
JSON error actually says so; otherwise it remains a generic HTTP failure. Provider bodies,
exception text and credentials are not sent to the browser or logged.

## What is NOT established about the reported production outage

- In the last 180 minutes the error log query had zero events; the bounded seven-day
  error query had four events, **zero intraday/Yahoo/Fugle events**. This does not prove health.
- This Codex environment's enforced network allowlist excludes Yahoo Finance and Fugle.
  No direct live provider request was attempted; a proxy CONNECT failure is not a provider 403.
- Current runtime `INTRADAY_SOURCE`, Fugle credential validity, plan entitlement and actual
  historical/timeframe=60 availability have not been inspected/proven. No credential was
  assumed valid and no provider, Secret, runtime setting or free/paid endpoint was enabled.
- Existing Fugle code requests `https://api.fugle.tw/marketdata/v1.0/stock/historical/candles/<id>`
  with server-only `X-API-KEY`. That is an implementation fact, NOT evidence of current lawful
  access/free-plan permission or successful production HTTP. Its volume convention remains
  the pre-existing adapter contract, not a newly measured provider fact.
- Formal 2330/6488 HTTP status, bar counts, MA60 and browser chart are **blocked/unverified**.
  Production `/api/intraday` was not invoked because GET may write its cache/cooldown to D1.
  Only subsequent separately authorized runtime acceptance can prove real recovery.

Therefore this patch fixes proven normalization/diagnostic defects; it does **not** claim the
external feed is restored or that production now draws candles. No silent fallback to fake bars.

## Tests actually rerun

```sh
node --test --test-isolation=none --test-concurrency=1 \
  tests/intraday-yahoo.test.mjs tests/fugle-60m.test.mjs \
  tests/intraday-display.test.mjs tests/premium-v22.test.mjs \
  tests/premium-v28.test.mjs tests/timeframes.test.mjs
node node_modules/typescript/bin/tsc --noEmit --incremental false
npm run build
```

- Related tests: **133/133 pass**, all rerun. In-memory SQLite test adapters are synthetic;
  no remote D1 is used. 2330/2327/6488 plus 2454/2317/0050 verify symbol/market mapping.
- Covers Yahoo 200/429/403/timeout/invalid JSON/empty/range, cooldown/cache/dedup, incomplete
  history, Fugle no-key/network failure, Taipei boundaries/final 30 minutes, gaps/duplicates/
  reverse ordering/OHLCV, actual chart SSR output and readable unavailable state.
- Existing daily/weekly/monthly raw/adjusted tests and unchanged CDP/MA/pivot/ATR tests pass.
  The daily aggregation/adjustment and resonance algorithm source files are not modified.
- Full typecheck: **fails with 146 existing errors**; the unchanged Premium baseline also
  has the exact same 146 diagnostics after path normalization. **Zero added/removed errors**.
  Examples include absent D1/Workers global typings and unrelated application errors.
  These are not fixed or hidden under this narrow task; typecheck is not reported as pass.
- Local Vinext build passes (also rerun after the repair). This does not deploy, restore D1
  or certify production providers. No browser/phone runtime acceptance is claimed by SSR.

## Scope and next acceptance boundary

Only intraday API/mapping/error presentation, Fugle error metadata, focused tests and this
report are changed, on the independent repair branch. No schema, credentials, membership,
ETF, heatmap, revenue, CDP formula, original/adjusted daily logic or theme is changed.
The existing 429 minimum 15-minute / maximum one-hour cooldown, 5-minute cache and per-symbol
pending dedup remain. There is no new retry loop or alternate-domain flood. Existing technical
tab polling is not redesigned; provider access still respects the persisted cooldown.

A future explicitly authorized deployment/runtime task must capture the first real Source
provider attempt, sanitized HTTP/status/count, cache provenance, then show valid bars and
MA60 only if at least 60 completed bars exist. Fugle requires separately verified entitlement;
network failure is not credential failure. This task grants none of that deployment or D1
write authority. Original Premium branches, both Sites, V2, scheduler and Secrets stay unchanged.
