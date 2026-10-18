# Premium dual-Site 60m release preparation — no deployment

## Verified targets (read-only, 2026-10-18 Asia/Taipei)

| Role | Site ID | Current version / rollback baseline | Market-data path |
| --- | --- | --- | --- |
| Premium Unlocked Source | `appgprj_6ac7d3e5dd448191a733e606cae4b7b2` | v20 / `f04182c037d4c422892b64d8f41c095d7a3dd8ab` | Yahoo primary; opt-in Fugle fallback |
| Premium Locked | `appgprj_6ac832f53dc48191aba115ae4ad6a064` | v18 / `077730e0d6436055407d2fa38bbf1555a89a1b56` | Existing member guard → protected Source → validated local cache |

Both Sites report a `FUGLE_API_KEY` marked Secret. No key value was inspected,
copied, logged or validated. Isolated-test-key success is not production-key
validity. Locked has the existing protected dispatch credential and its non-secret
upstream matches Source. The membership-mode setting is Secret on each Site; its
value was not inspected or changed.

The two deployed code histories diverge. Do not deploy the full Source branch over
Locked. The Locked preparation starts at its own v18 commit and ports only the
four shared minute-data modules below, retaining its own manifest, member guards,
UI, auth, trial, Admin and all other files:

- `app/api/intraday/route.ts`
- `lib/fugle-60m.ts`
- `lib/server-fugle-60m.ts`
- `lib/intraday-source-policy.ts`

The shared fix is Cloudflare-compatible `redirect: 'manual'` for minute-data
requests. Any 3xx remains unsuccessful and is never followed with an API key.
The normalizer, chart, MA/CDP algorithms and daily/weekly/monthly sources do not
change. Baseline repair-branch diagnostics and default-off fallback are retained.

## Future settings — not applied by this task

Source defaults to Yahoo because `INTRADAY_SOURCE` is absent. With the existing
Yahoo→Fugle design, Source needs BOTH explicit operator-approved settings:

```
INTRADAY_FUGLE_FALLBACK=1
INTRADAY_FUGLE_CONTRACT=lots-start-regular-v1
```

Both are absent on both Sites today and remain absent. The contract is an
attestation of source units/session semantics and entitlement, not proof produced
by setting an environment variable. Confirm it before enabling.

Leave Locked's provider flags unset and preserve its `PREMIUM_DATA_UPSTREAM` and
protected dispatch settings. Locked must not independently consume Fugle quota.
Its own Fugle Secret remains untouched and is not needed by this upstream path.

Fresh trusted cache suppresses provider calls. Yahoo 429/cooldown permits at most
one Fugle attempt with a 28-calendar-day range and no Yahoo retry. Non-429 failures
do not trigger this fallback. Per-symbol deduplication is per isolate, not a global
quota guarantee. The existing front-end refresh behavior is unchanged; use one
stock during initial acceptance rather than opening many tabs.

## Authorized next stage only

1. Confirm target IDs and deployed versions again; stop if either changed.
2. Confirm Source production key entitlement without displaying the key. Do not
   substitute the successful isolated-test key. Obtain explicit approval for
   Source flag activation and the normal API's validated cache writes.
3. Build/package each Site from its own prepared branch and its own manifest.
   Do not change membership settings or apply migrations. Deploy Source first,
   then Locked only after controlled Source acceptance.
4. One Source 2330 request: verify observed provider HTTP, completed-bar count,
   finite MA60, cache readback and actual chart. If Yahoo succeeds, Fugle should
   not be called; test the approved 429 path without flooding Yahoo.
5. In Locked, sign in as an ordinary permitted test member. Confirm the existing
   access/usage policy still runs before Source/cache reads, then compare the same
   stock/date with Source. An unauthenticated request must remain rejected.
6. Stop on source auth/rate-limit errors, invalid data, unexpected extra provider
   calls, permission changes or target mismatch. Do not retry loops or schedules.

## Rollback

Restore Source v20 and Locked v18 using their existing saved versions, independently.
Remove/disable only newly authorized Source fallback settings and redeploy their
configuration as required; retain both Secret values and Locked's upstream/auth
configuration. Code rollback does not restore D1. Trusted minute caches are not
deleted or relabeled; no schema migration, market backfill, ETL or schedule is part
of this release. Stop traffic rather than attempting an unapproved database restore.

## Local checks rerun for this preparation

- Source API/fallback/cache/member-boundary tests: 32 passed; chart/period tests: 4 passed.
- Locked-baseline port: the same 32 API tests passed; 2 targeted actual-chart/period tests passed.
- Actual local workerd accepts the shared adapter's manual redirect and refuses
  a simulated 302 with one attempt and zero external requests.
- Both local production builds passed. Source typecheck remains 146 existing
  diagnostics; Locked remains 145. Neither adds a diagnostic.
- A broader Source-only aggregation assertion does not pass on Locked's older
  unchanged canonical module: the old aggregator accepts millisecond timestamps.
  This is not introduced by this transport patch. It was not silently fixed by
  changing a protected aggregation formula; the new Fugle normalizer separately
  rejects sub-minute alignment. Locked's committed focused chart tests cover its
  actual renderer and period isolation rather than asserting this unrelated fix.
- Source and Locked membership modules, trial/auth code, chart implementations,
  daily/weekly/monthly data paths and their respective hosting manifests remain
  byte-for-byte identical to each preparation's own parent.

## Evidence boundaries

Owner confirmed isolated Site v2 displays real 2330 candles and MA60. That supports
the workerd compatibility correction, not production credentials, production cache
publication or live Premium access. Local API tests use synthetic provider replies
and in-memory Maps, not production D1. No production intraday API was called.
