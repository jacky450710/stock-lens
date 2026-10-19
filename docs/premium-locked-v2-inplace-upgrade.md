# Premium Locked V2: upgrade the existing member Site

## Scope and verified baseline (2026-10-19, Asia/Taipei)

Target remains `appgprj_6ac832f53dc48191aba115ae4ad6a064`.
This branch starts from `762c086ecd193272fe8a6cb5409e1650d1fe2aec`, the last
deployment whose success can currently be verified from platform records.

Read-only platform evidence:

| Version | Source commit | Latest deployment | Result |
|---|---|---|---|
| v19 | `762c086ecd193272fe8a6cb5409e1650d1fe2aec` | `appgdep_6ad48afc588c8191b2cdbb3da60a430a` | succeeded, settings revision 12 |
| v20, latest saved | `a4c2f91e4b4a656db2b9d9d6ee8ffc6f3085bf9b` | `appgdep_6ad4e13f191081919e238afc5bde5c56` | failed, Unauthorized, settings revision 13 |

The Site is active and has a live URL. Its latest saved version number does not
prove the live Worker commit. The recent 180-minute log query returned no events.
No production endpoint was invoked, and no deployment was attempted. A prior v20
success or exact current Runtime version cannot be inferred from these records.
The branch is explicitly compatible with saved v20 as well as verified v19.

## Minimal integration

Production files are individually selected from the existing reviewed integration
`f08ae8e5b8dd3a037c5af593d83aa12575386b9c`. This is not a checkout/merge of the
independent-V2 branch. No new UI or data layer is introduced.

- Reuse v20's one-tap heatmap selection, same analysis region, removed intermediate
  card, CDP-hour summary, global theme, and mobile compact technical/decision charts.
- Retain the later explicit intraday error presenter and parser validation fixes.
- Reuse Phase 2A's Locked-only identity, exact mode parsing, per-route admission and
  Worker boundary. Missing/incorrect mode returns 503 rather than becoming unlocked.
- Preserve existing membership algorithms; changes in `membership.ts` only add mode
  admission and extract the existing stock entitlement check for read-only guards.
  Admission can suppress Admin provisioning; authenticated member routes still use
  the existing authenticated UUID provisioner. No email/header Admin bootstrap.
- Preserve the exact hosting manifest, existing `DB` binding, all schema/migrations,
  member UI, signed Source transport, Fugle adapter, provider policy, snapshot cache,
  CDP/resonance calculation, and regular timeframe/adjustment logic.

Compatibility choices: keep the original single member ledger, passwords, UUIDs,
host-only cookies, five-credit rule, same-stock/date de-duplication, transactional
quota accounting and Admin implementation. Do not import the independent-V2
identity, null Site target, separate database/local ledger plan, credential
rejection or unconditional market-503 policy. The old Phase 2B planning file is
retained only as historical provenance-test input; it is not wired into the app
and is superseded for this upgrade by this document.

## Tests actually rerun

- **188/188 passed**, no exclusions in the selected suite. Includes a new test
  running the real v19 member implementation to create a synthetic account/session
  and then using the new handlers against the same isolated SQLite database.
  UUID, password hash, prior session, remaining quota and history survive without
  re-registration. Same-stock reanalysis preserves remaining quota.
- Actual member/Admin handler tests: login/logout, wrong/expired/forged session,
  exact-origin protection, ordinary-member Admin denial, UUID provisioning,
  five-credit allowance, repeated analysis and last-credit concurrency.
- Actual protected Source reader and signed heatmap route tests, Yahoo 429/Fugle
  fallback, cache/dedup, invalid data rejection, MA60/CDP, chart formatting and
  day/week/month raw/adjusted regressions. External HTTP is mocked; these tests do
  not demonstrate a production Secret or a live market request.
- Provenance checks assert unchanged schema, providers, Source contracts and member
  components. Core membership SQL and algorithms are compared with the actual
  baseline code, not a rewritten model.
- Local production build: **pass**. Root Typecheck: **fails with 145 existing
  diagnostics**, exactly matching a fresh v19 Typecheck after normalizing line
  locations and equivalent missing-type suggestions; no new semantic diagnostics.
- First test run missed an existing CDP test-fixture file. It was included from
  the reviewed source and the entire suite rerun successfully. No failing test is
  counted as a pass before that rerun.

Command for the successful selected suite:

```sh
node --test tests/locked-inplace-upgrade.test.mjs tests/locked-existing-integration.test.mjs tests/locked-fail-closed.test.mjs tests/locked-worker-boundary.test.mjs tests/locked-home-boundary.test.mjs tests/premium-admin.test.mjs tests/premium-shared-60m-display.test.mjs tests/premium-v28.test.mjs tests/cdp-hour-summary.test.mjs tests/market-heatmap.test.mjs tests/premium-v26-locked.test.mjs tests/intraday-chart-presentation.test.mjs tests/chart-presentation-regression.test.mjs tests/compact-status.test.mjs tests/fugle-60m.test.mjs tests/fugle-429-fallback.test.mjs tests/locked-existing-source.test.mjs
npm run build
node node_modules/typescript/bin/tsc --noEmit --pretty false
```

## Controlled upgrade readiness

Code integration is prepared; a new D1 is **not** required. No Site/version,
configuration, Secret, database, member record, quota or schedule was changed.
No independent-V2 work was continued. The existing V1 site remains untouched.

Before a separately authorized deployment:

1. Resolve the actual active Worker/version association and legitimate publication
   authorization. v20's recorded Unauthorized is not proof of present permission.
   Do not retry the known failing operation or bypass it by creating another Site.
2. Preserve the live artifact and settings as the rollback point. v19 above is a
   verified historical success; retain saved v20 too, without calling it verified
   live. Confirm the exact current runtime baseline immediately before deployment.
3. Confirm existing `STOCK_LENS_MODE` is exactly `locked` and that existing Source
   and Fugle settings remain intact. Do not copy, reset or print Secret values.
4. Verify the package contains no newly pending migrations. The branch changes no
   schema or migration, but Sites may apply pre-existing pending migrations during
   publish; inspect the migration plan before any future deployment. Do not approve
   a migration merely because build passed.
5. Publish only the reviewed existing-Site artifact after explicit authorization;
   preserve all existing environment settings, DB binding and paused schedules.
6. Verify anonymous API rejection, existing member re-login/session continuity,
   unchanged quota, UUID Admin and authorized Source reads. Use a designated test
   member for any action that can consume quota. Verify one-tap UI and true 60m,
   MA60/CDP with the user; local fixtures are not live acceptance evidence.
7. Stop on access, quota, data or provider regressions; restore the recorded code
   version as appropriate. Code rollback does not restore D1. Never clear cache,
   migrate/rebuild members or restart schedules to make acceptance pass.

Production backup/readback and publication permission are not newly verified by
this local preparation. They remain future deployment checks rather than a reason
to continue the abandoned independent-D1 architecture.
