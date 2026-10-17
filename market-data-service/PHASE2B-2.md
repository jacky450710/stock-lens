# Phase 2B-2 — owner-confirmed test identifiers, offline only

The owner confirmed these identifiers and observations in the Phase 2B-2 request:

- Independent Cloudflare account: `f3daff96c8ef17ca3dc70c3ef051546e` (Free plan).
- D1: `stock-lens-market-test`, `bdcfcca3-b13e-4fd4-95aa-62d370a53565`.
- Binding: `MARKET_DB`.
- Worker name: `stock-lens-market-data-test`; owner reports no same-name Worker
  in that account's Workers list.

These are **owner-reported**, not authenticated Cloudflare API results. This stage
does not log in, request/set a token, query Cloudflare, provision Secrets, deploy,
create a Worker, apply migrations, or write to D1.

The account ID is fixed only in `wrangler.jsonc` → `env.test.account_id`. Root/local
configuration and its placeholder D1 are unchanged. The offline preflight verifies
that the account is explicit (not inherited), matches the owner-confirmed ID, and
that the D1/name match the existing allowlisted test target. Wrong or absent account
IDs still fail. Implicit build hooks are still rejected.

`npm run preflight:test` now exits 0 for a valid **offline** configuration and
reports `offlinePreflight: pass`. Its account/D1/name evidence is labeled
`owner-reported` and `remoteApiVerification: not performed`. It still reports
`deploymentReady: false`: offline success does not authorize any remote operation.
This distinction fixes the previous always-blocked offline report without opening
the deployment, migration or Writer command paths.

All guards are unchanged: the local wrapper rejects remote D1 and test-env
deployment/dev/migration commands; all three feature flags remain `0`, Cron is
empty, `workers_dev`/`preview_urls` are false. No app Secrets are needed while the
service stays disabled. The SQL, runtime Writer and existing applications are
unchanged. No broad integration suite (which applies local migrations) is run.

Offline checks only:

```
npm run preflight:test
npm run config:test
npm run typecheck
npm run build:test:dry
npm run test:config
```

## Next separately authorized step

The owner would need to authorize **only** first creation/deployment of the named
test Worker in the pinned account, disabled flags unchanged. A trusted local
Cloudflare CLI/browser authorization channel is needed; Codex currently has no
verified Cloudflare deployment channel. No token is requested in this stage.

Before that write, recheck account/D1 and same-name Worker absence using an
authorized read-only interface; stop on a collision. Review a single Worker-only
deployment action in a later task, without migration/seed/update hooks. Do not
run it under this authorization or bypass the current wrapper guards.

D1 migration, bounded smoke writes, app Secret provisioning, enabling the service,
official fetches and Cron each remain outside that first deployment approval and
require their own explicit authorization. Premium/V2/Sites resources remain out
of scope.
