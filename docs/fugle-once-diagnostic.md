# Private Fugle 2330 one-shot diagnostic (not deployed)

Baseline Premium v20: `f04182c037d4c422892b64d8f41c095d7a3dd8ab`.
Parent repair: `485dd24eb612a1b6ac3502dfd7090b41e5a9079b`.
Branch: `fix/premium-60m-v20-diagnostics`.

## Scope and safe local commands

This is a **local/private harness module**, not an HTTP handler. Nothing imports
it from `app/`, no public endpoint is added, and no deployed source or settings
are changed. There is no CLI flag to fetch live data, no credential argument,
no environment/Secret access, no default `fetch`, and no storage implementation.

Run from the repository root (PowerShell or Bash):

```text
node scripts/diagnostics/fugle-once-local.mjs
node tests/fugle-once-diagnostic.test.mjs
node node_modules/typescript/bin/tsc --noEmit --target ES2022 --module ESNext --moduleResolution bundler --lib ES2022,DOM --skipLibCheck scripts/diagnostics/fugle-once.ts
```

The first command bundles in memory and returns
`OFFICIAL_RANGE_AND_PLAN_UNVERIFIED`, with null HTTP status and no network.
The tests inject synthetic HTTP responses; they do not exercise a real key,
real Fugle prices, trading-calendar completeness or a real subscription.

## Execution boundary

`createFugleOnceDiagnostic()` returns a fail-closed, in-memory one-shot function.
The default has **no authenticated transport capability**. A future separately
authorized private harness must supply one; the harness attaches authentication
inside a trusted credential-injection boundary. This module receives neither
the key nor authentication headers and must not retrieve an existing Sites Secret.

The operator must first check official plan access and the exact historical
date range, then supply the approved `from`/`to`, a public official documentation
reference and `officialRangeAndPlanChecked: true`. This is an **operator assertion**,
not automated proof of plan entitlement. The 31-calendar-day cap is an additional
local resource ceiling, not a statement that Fugle permits 31 days. If official
limits are unknown, do not construct an approval and do not send a request.

Only `2330`, timeframe `60`, the literal HTTPS Fugle historical URL, OHLCV fields,
and ascending sort are permitted. The range must be valid, non-future and bounded.
One instance can call the supplied transport **once**, including concurrent
invocations and failures. No retry, fallback, Yahoo, provider wrapper, D1, cache,
Cron or publication operation is invoked. The trusted transport must honor
`redirect: error` and `AbortSignal`; it must not retry or log request headers.
The private harness must run exactly one instance, not recreate it in a loop.
The one-shot flag is intentionally not represented as a durable/global quota.

The five-second bound covers both response headers and body reading. JSON is
limited to 512 KiB / 1,000 rows. Non-200 response bodies are discarded, and raw
exceptions/body text never enter the result. No raw quote, key or response is
persisted or printed. Optional future live execution consumes provider quota.

## Result and verification limits

Only HTTP status, fixed error code, raw/valid counts, first/last valid timestamps,
raw OHLCV validation, volume-unit verification and the 60-bar minimum are returned.
`null` HTTP means there was no observed HTTP response; it is not fabricated 401.
401/403 is `FUGLE_AUTH_OR_ENTITLEMENT_REJECTED`, not proof that the key is wrong.
Network failure is distinct from timeout. 429 terminates this instance immediately.

The raw inspector checks identity, numeric OHLCV, Taipei session alignment,
duplicate instants, valid dates, approved range and completed intervals. Valid
times are sorted by epoch, including mixed timezone offsets. Missing bars are
never filled. Counts can include valid rows within an otherwise rejected payload;
`ma60Minimum.met` describes **count only**, not analysis eligibility. Invalid rows
make the whole response invalid, even when 60 other rows exist.

For an otherwise valid response with at least 60 rows, the existing pure
`normalizeFugle60m` gate is also exercised. That adapter assumes start timestamps
and whole-lot volume multiplied by 1,000. Running it does not establish that those
assumptions match the real provider contract. Therefore this tool ALWAYS returns
`volumeUnitVerified: false`; its best outcome is
`FUGLE_RESPONSE_VALID_UNITS_UNVERIFIED`, never “Premium fixed” or production success.
No normalized prices or converted volume are output or published. Verify units
and the last 13:00–13:30 interval against current official documentation/response
before separately authorizing application integration. MA60 needs 60 completed
bars; its slope needs more. F1 also requires matching the CDP applicable date and
confirmed pivots. A successful historical request alone cannot prove F1/chart success.

## Current blockers and next separately authorized step

- The current executor's enforced network policy does not allow
  `developer.fugle.tw` or `api.fugle.tw`; do not bypass the proxy or probe them.
- The runtime reports no Fugle credential binding for this isolated executor.
- The existing Premium Secret is only confirmed as deployed configuration metadata.
  No supported mechanism to reuse it outside that Site without extracting/copying
  it has been verified. This tool does not add such a mechanism.
- Official SDK confirms historical/timeframe=60, but current free-plan entitlement,
  permitted exact date range, units and real candle response remain unverified.

Minimum next stage (not executed):

1. Authorize read-only official documentation access and verify account plan,
   historical-minute retention/query limits and permitted use. Choose the shortest
   allowed range likely to include >=60 completed regular-session candles. Do not
   infer those permissions from a locally correct request or an internal README.
2. Identify an owner-approved **private isolated executor** with allowed Fugle
   egress and credential injection. To reuse the Sites Secret, first obtain a
   supported platform mechanism for using that binding without exporting its
   value. If none exists, stop; do not copy the Sites Secret into local files,
   GitHub, another Worker or chat. Any alternate owner-managed credential setup
   requires separate authorization outside this task.
3. Authorize exactly one GET through that executor, in memory, with this tool and
   a trusted no-retry transport. It must not mount a public Site route and must
   not call `/api/intraday` or `tryFugle60m` (those can write caches).
4. Review the sanitized result. 401/403/429, timeout, invalid response, unverified
   units or insufficient history remain blockers. No automatic second request.

No new Worker/Site, Secrets changes, production deployment, D1 access or scheduler
operation is part of this delivery. No resources need to be deployed to run the
local mock tests. A private runtime deployment, if required later, needs explicit
approval of its target, authentication, egress and Secret-binding capabilities.

## Local verification for this change

- `node tests/fugle-once-diagnostic.test.mjs`: 37/37 synthetic tests passed.
  Includes 200/401/403/429/302/500, header/body timeout, network error, malformed
  JSON, HTML, size limits, insufficient bars, invalid OHLCV, mixed offsets,
  ordering, duplicates, fixed symbol/range, repeated/concurrent calls and redaction.
- Targeted TypeScript check for `fugle-once.ts` and its imported pure modules: passed.
  This is not a claim that the entire existing project typechecks.
- In-memory esbuild bundle: passed, 14,498 bytes; dependency inspection found no
  Site route, server cache, D1, membership or market-data-service imports.
- Safe local command: returned null HTTP / unverified official range, with no
  authenticated transport and no real network request.
- Live Fugle request, production smoke test, chart validation and deployment:
  **not run**. The 37 tests are not evidence of real provider access.
