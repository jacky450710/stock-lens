# Premium Locked V2 — independent member ledger

Baseline: `f08ae8e5b8dd3a037c5af593d83aa12575386b9c`.
Branch: `feature/premium-locked-v2-independent`.

V1 support case #17630967 is **not** a prerequisite for this branch. V1, Source,
Unlocked and Probe were not modified. No hosted member rows, secrets, settings,
versions, database APIs or market endpoints were accessed by this implementation.

## What is implemented

- The existing full stock UI, heatmap, 60-minute chart, MA60 and CDP engines remain
  unchanged. Original membership handlers, hashing, sessions, UUID administrator
  provisioning, quota transactions and all schema/migrations remain unchanged.
- Immutable build identity is `premium-locked-v2`. Missing/invalid mode or
  `unlocked` never bypasses membership. Every existing API retains its local guard.
- Hosting manifest has `project_id: null`: it targets **no existing Site**.
  `DB` is only a logical declaration, not proof of a new hosted database. The Vite
  database name is local-only and its placeholder UUID is not a hosted identity.
- V2 has no Worker update/sync/export entry points, scheduled work or response-
  initiated background refresh. Internal operational paths return 503.
- Auth/member/Admin routes operate against only the provided local `DB`. Market
  admission remains closed in code, after the applicable membership check, with
  `LOCKED_V2_MARKET_NOT_CONFIGURED`. It cannot silently connect to V1 or Source.
- Source/provider/email configuration is refused at startup rather than accepting
  copied credentials. This first independent preparation has no egress enable
  switch. Future reviewed V2 data access will require a separate change. Existing
  provider, normalizer, chart and analysis implementations have not been deleted.
- `MEMBERSHIP_ADMIN_MEMBER_ID` may designate an independently created V2 account
  UUID after its credentials are verified. No email/header bootstrap is added.
  V1 account UUIDs, sessions, remaining credits and histories are not imported.

## Actual local acceptance

Tests use only `.invalid` synthetic accounts, mock provider payloads, and isolated
SQLite databases. They do not establish hosted D1 isolation or real market access.

1. Real signup/login/logout/member/Admin handlers; five initial credits; secure,
   HttpOnly, SameSite=Strict host-only sessions; wrong password, forged/expired
   session and CSRF rejection; ordinary members denied Admin.
2. Same email in two independent synthetic ledgers gets distinct UUIDs. V2 signup,
   quota operations and Admin provisioning leave the other synthetic ledger intact.
3. Duplicate same-symbol/date requests charge once; distinct concurrent requests
   competing for the last credit permit exactly one charge.
4. Admin quota operation is audited once on replay. Closing/reopening V2's local
   file database preserves its independently created accounts and quota.
5. Missing/invalid mode, inherited external credentials, unconfigured market
   access and operational paths cannot start handlers, write data, deduct quota
   or fetch upstream. Worker scheduled handler does nothing.
6. Historical SHA-256 provenance remains asserted for membership/schema/analysis.
   `tests/locked-v2-provenance.json` records only the five reviewed V2 differences
   to the prior safety-file evidence; it does not replace the original evidence.

Final scoped results: **103/103** V2 security/member/analysis tests and **41/41**
pure normalizer/provider-contract units passed (144 total). Offline preflight,
new-module Typecheck and the final local application build passed. No hosted tests
were run. Five V1 route integration tests were explicitly excluded from the
normalizer run; they are not counted as passed.

Commands actually run:

```sh
node scripts/locked-v2-preflight.mjs
node --test tests/locked-v2-independent.test.mjs tests/locked-fail-closed.test.mjs tests/locked-worker-boundary.test.mjs tests/premium-admin.test.mjs tests/locked-existing-integration.test.mjs tests/locked-home-boundary.test.mjs tests/premium-shared-60m-display.test.mjs tests/premium-v28.test.mjs tests/cdp-hour-summary.test.mjs tests/market-heatmap.test.mjs tests/intraday-chart-presentation.test.mjs tests/chart-presentation-regression.test.mjs
node --test --test-skip-pattern='real local D1:|failure of both sources|Locked server membership' tests/fugle-60m.test.mjs
node node_modules/typescript/bin/tsc --noEmit --skipLibCheck --target ES2022 --module ESNext --moduleResolution Bundler lib/locked-v2-isolation.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false
npm run build
```

Initial broad regression attempted 197 tests: 159 passed, 38 failed. The failures
were old V1 provider/Source integration assumptions (including one setup failure),
which conflict with V2's new deliberate closed data plane. They are **not reported
as passes**. The final selected V2 suite and pure normalizer suite are separate.
Five V1 provider-integration cases in the normalizer file are explicitly excluded;
`fugle-429-fallback`, `locked-existing-source`, and `premium-v26-locked` are not
V2 admission acceptance tests. Their files remain unchanged. Real V2 market/API
integration is pending and must be tested when separately authorized.

Full Typecheck: **fails**, 145 existing baseline diagnostics. Comparison removes
line/column changes and alternate TypeScript suggestions for the same missing
global type; no new semantic diagnostics. New isolation module typecheck passes.
Build success is not a claim that the existing root typecheck is clean.

## Why no Site/database was created

The current Sites storage contract says declaring `d1` provisions/connects hosted
resources and that local/hosted databases are separate. The available database
overview/table tools expose a Site binding and tables, not a backing database UUID
or a pre-creation exclusive/new database guarantee. A new Site name, an empty table
list, a different logical binding, or the local placeholder UUID is insufficient.

Official documentation checked on 2026-10-19:
https://learn.chatgpt.com/docs/sites/data-and-connections
It documents D1 support, but not the isolation evidence required by this task.
The Sites storage skill likewise does not provide that evidence. This is a
verification limit, **not a claim that Sites never isolates databases**.

The user's condition requires this proof before creating a Site. Consequently no
new Site, hosted DB, deployment/version or real URL was produced, and no attempt
was made to redeploy V1 or reuse Probe's storage. `deploymentReady` stays false.

## Smallest next action

Obtain a supported platform statement/operation that provisions a fresh,
Site-exclusive DB and yields a resource association or equivalent verifiable
isolation evidence without binding any existing database. No member contents are
needed. If this is unavailable in Sites, an independently owner-controlled test
database/hosting option requires a separate explicit resource authorization.

After proof: create one new owner-private Site; save its returned ID into this
branch's manifest; verify new DB association; apply the unchanged schema only to
that DB; independently register synthetic test member/Admin accounts. Set only
`STOCK_LENS_MODE=locked` and, after account creation, the new V2
`MEMBERSHIP_ADMIN_MEMBER_ID`. Never copy V1 secrets/accounts or change V1 settings.

Market data is a separate pending dependency: arrange a reviewed exact V2 reader
grant or V2-owned lawful provider credentials. No existing Source token can be
copied and no existing Source configuration may be changed under this task.
Authorize that integration separately, then verify true 60-minute/MA60/CDP and
heatmap through authenticated V2 requests; synthetic tests do not fulfill it.

Keep private until hosted register/login/logout, five-credit/duplicate/concurrent
accounting, UUID Admin, all unauthenticated API denials, actual market provenance
and no V1 writes are demonstrated. On failure stop V2 only; code rollback does not
restore D1. No public rollout, background jobs or schedules are authorized.
