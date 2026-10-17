# Yahoo 429 → opt-in Fugle fallback (not deployed)

Parent: `b7e0e97495dca7dcfa232d04ded5281c8dc96676` on
`fix/premium-60m-v20-diagnostics`. This change does not activate a provider,
deploy a Site, access real D1 or change Secrets/schedules.

## What the new external evidence proves

[Owner-reported acceptance metadata](evidence/fugle-2330-owner-acceptance.json)
records the independent Mac request: 2330 / 60m / 2026-09-20 through 2026-10-17,
HTTP 200, 85 raw rows, first 09/21 09:00+08:00, last 10/16 13:00+08:00.
No raw prices, volumes, responses or credentials are committed. This is attributed
owner evidence, not a Codex replay. The test credential is not the production key.
No synthetic 85-row reconstruction is created or presented as those real candles.

The reported timestamps match the existing offset-aware parser and Taipei session
alignment. The final start at 13:00 is represented as ending at 13:30, without
inventing an extra 30 minutes or an extra candle. First and last timestamps do not
prove the intervening rows are valid or consecutive. The full response (exchange,
market, type, timeframe, every OHLCV row) was not supplied, so full normalizer
compatibility remains unverified. Existing identity gates are not relaxed.

Official SDK reference checked read-only:
https://github.com/fugle-dev/fugle-marketdata-sdk/blob/8e379236d82e18e664db25c4a42294915a90997b/core/src/models/candle.rs

It documents timezone-bearing intraday timestamps and numeric volume, but does not
specify the unit for historical timeframe=60. Current access to the developer docs
is blocked by this executor's allowlist. The old adapter's lots→shares conversion
and interval-start/regular-session assumptions therefore remain deployment gates,
not facts proven by SDK types or by the owner's count. Reference for owner review:
https://developer.fugle.tw/docs/data/http-api/historical/candles/

## Default-off integration

No runtime setting has been changed. Future activation requires BOTH:

```text
INTRADAY_FUGLE_FALLBACK=1
INTRADAY_FUGLE_CONTRACT=lots-start-regular-v1
```

The contract setting is an explicit operator attestation after verifying official
volume units, interval-start convention, regular-session coverage and plan access;
it does not itself establish any of those facts. Do not set it merely to bypass
the gate. Missing either value means the new fallback cannot run. The production
`FUGLE_API_KEY` remains a server runtime binding; it is not read by the developer
tools or copied to the branch. Its actual validity/entitlement is still unknown.

The fallback applies only while primary source selection is Yahoo and no protected
upstream is configured. Existing explicit Fugle-primary behavior is retained.
The Locked membership guard and protected Source routing remain first.

Flow:

1. Return a valid fresh cache first. Fugle cache uses its actual source's TTL even
   when Yahoo is primary; force refresh cannot bypass that TTL.
2. If an active Yahoo cooldown represents 429, do not call Yahoo. With both gates
   enabled, try the existing Fugle server adapter once. Other cooldown/error classes
   do not activate this fallback.
3. Otherwise make the original bounded Yahoo request. Only a real HTTP 429 saves
   the original Yahoo cooldown and allows one Fugle attempt. There is no second
   Yahoo call, multi-host loop or automatic source cycling.
4. Fallback calls set `maxAttempts:1`, 3-second provider timeout, and a 28-calendar-
   day query window (27-day date subtraction). That matches the owner's tested span,
   not a guarantee for other dates/accounts. The old primary adapter defaults are
   unchanged. Returned dates must lie within the actual requested range.
5. Enforce identity, finite OHLCV, nonnegative safe-integer canonical share volume,
   unique ordered instants, completed session bars, >=60 bars and existing snapshot
   regression/completeness gates. Never fill missing bars or derive them from day K.
6. Publish only a valid snapshot using the existing cache writer after separate
   runtime authorization/deployment. Older fallback snapshots cannot replace newer
   trusted data. Failures retain a trusted stale snapshot or return unavailable.

Fugle has its separate persisted cooldown and existing per-symbol dedup/concurrency
limit. A Fugle failure is never sent back around the Yahoo path. Safe API errors
distinguish Fugle HTTP 401/403/429, network, timeout, invalid data and insufficient
history. No provider exception bodies or authentication values are logged.

## Before any deployment/activation

- Verify historical-minute volume unit officially; the code currently assumes lots
  and converts to shares. Reject rather than guess if the actual contract differs.
- Validate the real returned metadata and all 85 rows using the existing normalizer
  in the separately authorized private environment. Raw-count success is not OHLCV
  success or a valid MA60 calculation.
- Confirm the actual production credential has this endpoint/plan permission without
  exposing it. The independent Mac key does not establish production-key validity.
- Confirm query-range limits for that credential; the single successful historical
  range does not guarantee all rolling windows or all stocks.
- Authorize any runtime deployment, configuration activation and cache writes in a
  later task. Nothing is deployed or enabled by this commit.
- Existing rate budget is per isolate, not an atomic global account quota. Concurrent
  instances can race before persisted cooldown is visible. Start controlled and
  inspect real quota/error evidence before broader use; no new global service is added.
- Historical freshness must match the CDP applicable date for resonance. Existing
  F1 date gates remain; a valid chart can still have unavailable cross-day resonance.
- A process-local pending map is not a cross-isolate lock. Existing publication
  validation remains in place; this task does not redesign the writer/storage layer.

## Local verification boundary

`node tests/fugle-429-fallback.test.mjs` injects synthetic provider responses and an
in-memory Map in place of snapshot storage. It does not call real Fugle/Yahoo or
write any D1 database, including local D1. The tests' generated candles are only
fixtures, not a reconstruction of the owner's real evidence.

Related pure parser/display/diagnostic tests, local build, and typecheck comparisons
are reported with this change. The full baseline has 146 existing TypeScript errors;
compare the exact error lines against the baseline, not just the aggregate count.
None of these local checks constitutes production source/cache/chart acceptance.

Checks actually rerun for this change:

| Check | Result |
| --- | --- |
| New fallback route/adapter tests, in-memory storage only | 29 passed |
| Existing intraday display/parser regression tests | 4 passed |
| Existing v28 resonance/CDP pure tests | 24 passed |
| Existing isolated one-shot diagnostic tests | 37 passed |
| Targeted TypeScript check for Fugle adapter/source policy | Passed |
| Full project TypeScript check, baseline vs change | 146 vs 146; exact added/removed diagnostic lines: 0/0 |
| `npm run build`, local production artifact only | Passed |
| Live provider requests, D1 operations, deployment/config changes | Not run |

The local build is not a deployment and does not apply either switch. Snapshot
operations in the new route tests are Map operations, not D1 writes. Old tests
that use real local D1/SQLite were not rerun under this task's no-D1 restriction.
