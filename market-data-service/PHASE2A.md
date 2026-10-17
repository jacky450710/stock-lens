# Phase 2A — test configuration only

Environment: `test`, Worker name (configuration only): `stock-lens-market-data-test`.
Binding remains `MARKET_DB`. The local placeholder binding is unchanged; the test
binding explicitly declares `stock-lens-market-test`, never a Sites `DB` binding.

**Blocked target:** owner supplied `bdfcca3-b13e-4fd4-95aa-62d370a53565`.
Its first segment has 7 hex digits; a UUID needs 8-4-4-4-12. It is retained verbatim
for review, not padded, guessed, verified against Cloudflare, or treated as ready.
The owner must copy the complete ID from the D1 details page. No Secret is needed
for that correction. Region/Free plan/replication are owner declarations, not
settings this change modifies or independently verifies.

Safe checks for this stage:

```
npm run config:test        # Wrangler schema + fail-closed target policy; exits 2 for invalid ID
npm run typecheck
npm run build:test:dry     # esbuild offline artifact; NO `wrangler deploy` invocation
npm run test:config        # no migrations, D1, local servers, provider requests or Secrets
```

Wrangler schema acceptance is not database ownership/UUID verification. A passing
offline build cannot clear the invalid target ID. The test service, fixture mode,
official source fetching, public URLs and Cron are all disabled. No Worker exists
as a result of this configuration. `remote:false` disables Wrangler's remote dev
binding; it is not a D1 IAM read-only permission. Runtime writes are disabled by
`SERVICE_ENABLED=0` and no credentials have been set.

The local wrapper rejects all `--remote` variants. With `--env test`, only the
configuration/type-generation command is allowed; test migration, D1 execution,
dev and deploy are rejected before Wrangler starts. The original Phase 1 local
scripts remain available but were **not run** in Phase 2A. In particular, neither
`npm test` (contains a local migration integration) nor `npm run build` (legacy
Wrangler dry-run command) is used in this stage.

`migrations_dir` points to the existing `migrations` directory; no SQL or Writer
logic was changed. Merely reading/building this config does not apply migrations.
Future application requires a **new explicit owner authorization**, corrected
and verified test target/account, scoped Cloudflare access and a separately
reviewed command. This branch provides no remote migration/deployment command.

No Premium/V2 file, Sites D1, member, market source or schedule was changed.
No Cloudflare API request, resource creation, Secret setup, database write or
deployment is part of these checks. A later authorization must separately cover
test Worker creation/deploy, D1 migrations, server Secrets and controlled smoke
tests; nothing here grants or performs those actions.
