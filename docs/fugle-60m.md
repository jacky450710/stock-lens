# Fugle 60-minute adapter

Current deployment gates and owner-reported external evidence are documented in
[Yahoo 429 fallback](fugle-yahoo-429-fallback.md). In particular, the unit/plan
claims recorded below were not independently reverified in the restricted current
executor; they must not be used alone to activate the default-off fallback.

Only `/api/intraday` is extended. The existing `HourBar`, D1 snapshot helper,
Yahoo fallback and analysis functions remain in use. There are no migrations,
UI changes, daily/adjusted-source changes or new dependencies.

## Official contract checked 2026-10-16

- [Historical candles](https://developer.fugle.tw/docs/data/http-api/historical/candles/):
  `GET https://api.fugle.tw/marketdata/v1.0/stock/historical/candles/{symbol}`,
  `timeframe=60`, `from`, `to`, `sort=asc`, OHLCV fields only.
- [Authentication](https://developer.fugle.tw/docs/data/http-api/getting-started/):
  runtime server secret `FUGLE_API_KEY`, sent in `X-API-KEY`, never a URL/client value.
- [Basic/free plan](https://developer.fugle.tw/docs/pricing/): historical stock API
  60/min. No paid indicators, snapshots, corporate-action or WebSocket API is used.
- [v1 timestamp convention](https://developer.fugle.tw/docs/data/migration-guide/):
  candles use interval-start timestamps, unlike the earlier v0.3 chart convention.

The historical API is updated by 16:30 Taipei on trading days. It does **not**
make this adapter an intraday live-quote service. Its actual effective date is
retained. Existing date-regression and CDP-applicable-date checks still apply;
yesterday's historical candles cannot be presented as today's CDP resonance.

## Mapping and validation

Only the existing numeric-symbol TWSE/TPEx stock/ETF scope is accepted. Response
symbol, exchange, optional market/type and timeframe must match. Timezone-bearing
timestamps are canonicalized to ISO instants, with `Asia/Taipei`/Taipei trade date.
Unrecognized timestamps (including a standalone 13:30 start), weekends,
non-hour-aligned starts, future/incomplete historical bars, invalid OHLCV and
duplicate instants reject the response; they are not shifted or filtered to fit.
The existing regular-session representation ends the 13:00 bar at 13:30. A real
zero-volume provider candle is retained; missing candles are never filled.

Fugle whole-lot stock/ETF minute-candle volume is in **lots**, whereas canonical
volume is in **shares**. The adapter multiplies by 1,000. Indices and emerging
market data have different units and are rejected, not guessed.

At least 60 completed provider candles are required. `inputCount=expectedCount=1`
means one direct provider candle, not twelve synthesized 5-minute observations.
The publication gate accepts that explicitly identified provider proof and retains
all existing Yahoo fine-input, date, OHLCV, volume-regression and completeness checks.
No MA, ATR, pivots, strengthening stages, support/resistance or CDP formulas change.

## Cache, quota and fallback

- Positive cache: existing `intraday60:{symbol}` trusted D1 snapshot. Ten minutes
  during Taipei weekday 09:00–16:30, one hour otherwise. Invalidate across the
  16:30 historical-publication boundary. `refresh=1` cannot bypass a fresh Fugle cache.
- Existing request coalescing plus a server-adapter pending map; at most two Fugle
  requests in flight. Per-isolate budget is 40 attempts/min including retries.
  This is local headroom, not a claim of a cross-isolate atomic global quota.
- Persistent auth/429/timeout cooldown uses the existing D1 snapshot helper;
  per-symbol invalid/empty responses use separate retry records. Yahoo backoff
  does not suppress a Fugle attempt. Concurrent Workers can share the resulting
  429 cooldown, but the basic-plan credential must not be reused by unbudgeted jobs.
- Three-second timeout per attempt, at most one retry with 1.25-second backoff for
  network failures/5xx. 401/403, 429, empty and invalid responses are not retried.
  429 respects bounded `Retry-After` through the existing retry policy.
- Failure preserves the existing Yahoo route, then the last trusted stale snapshot
  or the existing honest unavailable response. Published source remains `fugle`
  when stale Fugle data is retained. Logs contain event, symbol and fixed reason only.
- Premium Locked retains its existing member guard and trusted Source transport;
  it does not issue a duplicate Fugle request when that upstream is configured.

## Verification boundary

`node tests/fugle-60m.test.mjs` exercises explicitly synthetic contract fixtures,
actual local SQLite/D1 snapshot read/write, route fallback, deduplication, cache and
existing analysis consumers. `node tests/premium-v28.test.mjs` checks the unchanged
60m/CDP algorithms. Fixtures do not verify real prices, trading holidays or the
provider's actual 60m closing-auction response.

No Fugle secret is configured in this execution environment and the executor's
outbound allowlist does not include `api.fugle.tw`. Live controls (2330, 2454, 2317,
0050, low-price 2409 and split-history 2327) therefore remain **unverified**.
The same symbols plus TPEx 6488 have local contract tests only. Before enabling,
verify real API responses, especially the final candle's start time, volume unit
and applicable date. If the real provider contract differs, validation must reject
it and fall back; do not fabricate an alignment or publish a guessed conversion.

Production configuration is owned by Sites Secrets, not this document or the
local executor. Deployment and live verification must be checked independently.
The `fugle_60m_success` server event records the validated candle count, effective
date, last OHLCV bar, publication outcome and MA60 from the existing indicator
function; it never records credentials. Local fixtures are not production evidence.
