# Stock Lens independent market data — Phase 1

Local-only Workers + D1 MVP. All changes live in this directory. No Premium
application, database, membership, minute source, schedule, or Site is connected.
The root/local UUID is a **local placeholder**. `env.test` pins the owner-reported
independent test account and D1; remote ownership is not API verified.

## What runs

```
create job → one official daily fetch → validate/write ≤10 rows per step
           → verify ≤10 stored rows per step → atomic immutable publication
           → authenticated paginated Reader → server-side Premium format adapter
           → local SQL export + authenticated schema manifest
           → AES-256-GCM private files → NEW isolated SQLite restore + reconciliation
```

There is no Cron, queue, persistent daemon or automatic whole-job loop. Each
`POST /admin/jobs/:id/step` advances **one bounded unit**. Checkpoints survive a
Worker restart. The test driver has a hard 30-step ceiling and only uses fixtures.
A future authorized scheduler must call bounded steps, not keep a request open.

### Reused code, unchanged

- `../lib/market-daily.ts`: `parseTwseMiIndex`.
- `../lib/canonical-market.ts`: date/number normalization.
- `../lib/data-integrity.ts`: `validDate`, `latestCompletedDate`,
  `priceIntegrity`, `assertSnapshotIntegrity`.
- `../scripts/private-market-backup-store.mjs`: private file permissions,
  AES-256-GCM, fresh IV, authenticated object names, ciphertext/plaintext hashes.

This does not import the Premium application, membership service, ETL or UI.

## Local verification

Use Node >=24 and the repository's installed dev dependencies; no new packages.

```sh
cd market-data-service
npm run db:migrate    # Wrangler --local only
npm run typecheck
npm run build:test:dry # Offline esbuild ONLY, no wrangler deploy invocation
npm test
npm run verify:official -- 2026-10-14  # ONE public request, NO DB writes/retries
```

`npm test` creates a new ignored `.local/wrangler-run-*` project, applies the real
D1 migration, starts a local workerd server with fresh test-only HMAC keys,
tests HTTP writes/reads, stops/restarts the Worker halfway through, and restores
the encrypted SQL export to another **new** SQLite file. It does not erase any
existing local D1 or contact a Premium endpoint. Loopback permission is required.
Run `npm run build:test:dry` first because the integration test uses its artifact.

`verify:official` requests TWSE's official daily API once, validates the exact
date/status/headers, then validates at most 25 raw records per normalization unit.
It reports the official result independently of fixture tests. No data is inserted.
Network failures produce `blocked`, never a fixture replacement. Its report and
provider response stay ignored under `.local/`.

## API and authorization

Default: **disabled**, official fetch disabled, fixtures disabled. No public
unverified market endpoint exists. The Worker has no `scheduled` handler.

- `POST /admin/jobs`: `{ tradeDate, idempotencyKey }`; create only, never fetches.
- `POST /admin/jobs/:id/step`: `{ batchSize?: 10 }`, integer 1–25.
- `GET /admin/jobs/:id`: checkpoint and sanitized metrics/error codes.
- `GET /v1/snapshot?key=official-price-day:TWSE:YYYY-MM-DD&cursor=0&limit=100`.
  Later pages pin `version`; only an immutable published version is readable.
- `src/client.ts: readCompatibleSnapshot` verifies per-row hashes, contiguous
  ordinals, counts, version and the complete hash chain, then returns:

```ts
{ data: { market: '上市', source: 'TWSE', tradeDate, rows, completeness },
  dataDate, updatedAt, generation }
```

No existing Premium Reader has been switched to this service. The client helper
is **server-side only**, because it holds the reader credential.

Two different random >=32-character keys must be injected server-side:
`ADMIN_KEY` and `READER_KEY`. Never put keys in a browser, URL, repository, log,
or this configuration file. The test suite generates its own ephemeral keys.
No production key, account ID or token is needed for Phase 1.

Requests use HMAC-SHA256 of method, exact URL path/query, timestamp, nonce and
SHA-256 of body (`signedHeaders` helper). Signatures expire after 60 seconds;
nonces cannot replay. Admin and Reader roles cannot substitute for each other.
Frontend user/role headers have no authority. This same check runs on a direct
Worker URL. Rate limits: admin 240/minute, Reader 120/minute per service key;
expired nonce/rate entries are deleted in bounded batches. No sensitive data is
stored in these tables. Future deployment should also use platform request limits.

Local fixture creation additionally requires `ALLOW_FIXTURES=1` **and** a loopback
hostname. Such versions use `provenance=fixture`; the default official Reader
cannot return them. Tests never label fixture data official.

## Data and publication boundaries

- Only `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX` is fetched, with
  `date=YYYYMMDD&type=ALLBUT0999&response=json`. No arbitrary provider URL input.
- 10-second timeout, <=2 MB streamed response, at most one redirect to the exact
  official origin/path, JSON content-type, exact official date and `stat=OK`.
- Daily response: 1,000–5,000 raw records (fixture minimum 1); every required
  header must exist. The lower bound is a conservative modern-market sanity
  fence, **not** independent proof of the issuer's universe size. Older smaller
  markets are deliberately unsupported in Phase 1.
- Each write: <=25 raw rows, default 10; normalized row <=32 KiB. Validation and
  the existing integrity gate run before each staging insert; every inserted
  batch is read back and compared before checkpoint advancement.
- Volume is **shares**; turnover is **TWD**. No fake zero, date or OHLC is created.
- Existing canonical numeric 4–6 digit symbol scope is preserved. Alphanumeric
  instruments are counted as outside scope, not quietly claimed covered.
- All-missing official OHLC records are explicitly excluded with symbol/reason,
  even where the official full-day table contains nonzero volume. Partially
  missing OHLC or invalid volume/turnover fails the job.
- Phase 1 does not import a second session's trusted reference. The existing
  integrity gate clears inferred previous close/change/pct; these remain null.
  The Reader explicitly reports **partial** completeness and the missing dated
  reference. Validated OHLC rows are not advertised as complete change coverage.
- Staged rows are append-only and checked by unique symbol/ordinal constraints.
  A crash after inserts before checkpoint retries with `ON CONFLICT DO NOTHING`
  plus exact readback; conflicting content fails, never overwrites.
- A 30-second job lease prevents concurrent advancement. All phases use database
  time plus token/expiry fences. SQL CHECK assertions inside atomic batches reject
  stale ownership and wrong state-write counts, rolling back publication entirely.
  An expired owner cannot change a successor's checkpoint, error or metrics.
  See `PHASE2E.md` for the local-only migration and deterministic interleaving tests.
- Sealing freezes count, root hash, source, date and coverage metadata. A separate
  paginated verify phase hashes every stored row again before publish.
- Publication is atomic. SQL triggers forbid modifications/deletion of sealed or
  published content and date→version mappings. A different version for an already
  published date is rejected; corrections need an explicit future version policy.
- No incomplete/failed job is readable. Each job is for one date and one market;
  there is no TPEx, full-market derived pipeline or Locked replication in Phase 1.

Fetch attempts are persisted, at most 3, with 30/60/120-second backoff; advancing
the job is explicit. There are no automatic retries in one HTTP request. A caught
1102/resource error marks `resource_exceeded` and stops that job. A host-terminated
Worker cannot catch its own fatal CPU error: a future external driver MUST stop
on HTTP/Cloudflare 1102, not replay the same unit. No such production driver or
schedule is enabled here, and production CPU safety has not been certified.

## Backup and isolated restore

The backup allowlist is `jobs`, `publications`, `quote_versions`, `quotes`,
and the empty `transaction_guards` assertion table (schema required at restore). Authentication rate windows/nonces are ephemeral and excluded. There
are no membership tables, passwords, session records or secrets in the schema.

The local integration test stops the only writer before export, inspects the
allowlisted schema/counts/table content hashes and published roots before and
after Wrangler's local SQL export, and requires equality. This is a **quiescent
local** backup; it makes no claim about Sites D1 or an online production dump.

Wrangler's table-filtered dump omits triggers. The encrypted manifest therefore
also carries the exact allowlisted table/index/trigger DDL with a schema hash.
Restore loads the SQL into a new database, restores omitted indexes/triggers,
then validates the entire inventory and checks immutable-write rejection.
Future production exports require a separately verified export consistency method.

`scripts/backup.mjs` exports `inspectDatabase`, `encryptSqlBackup`, and
`restoreSqlBackup` for reuse. SQL is split into 32-KiB byte chunks, then encrypted
using the existing AES-256-GCM helper. Each chunk has length and SHA-256; the
encrypted manifest binds chunk receipts, SQL hash, schema hash, table hashes,
record counts, immutable version roots, timestamps and consistency status.
Deterministic sorted-key JSON serialization is used for all manifest/hash input.

Files/directories use 0600/0700 permissions. Fresh IVs, authenticated object
names, exclusive-create writes and no symlink following are inherited from the
existing helper. The caller supplies the random 32-byte encryption key in memory
and keeps it **separately**, under owner-controlled secret custody. Save the
returned manifest receipt privately; never save the key beside the archive.
Tests use an ephemeral key, restore immediately, then discard that key; those
fixture archives are not a production backup. Nothing under `.local/` is committed.

Restore refuses an existing destination (including repeated import), verifies
GCM/hash/length/schema/rows, rejects external-file SQL, and removes a failed new
destination. Corrupted ciphertext, wrong key, same-length row mutation and
duplicate-import handling are tested. Restore never targets a running D1.

## Resource measurement and possible cost

`GET /admin/jobs/:id` contains `last_metrics`: batch limit, stage, SQL statements,
D1 `rows_read` / `rows_written` / query duration, and wall time. CPU/memory are
explicitly null: local wall time is not Worker CPU. The meter covers the step,
not authentication queries or Reader calls. D1 writes include index overhead.
The final status read is outside the stored step metric; budget it separately.

Hard limits: 2 MB request/source, 5,000 raw rows/day, 25 rows/write, 32 KiB/row,
100 rows/Reader page with a 180-KB row-payload prefix limit. Fetch/parse is a
separate bounded daily stage; it does not also run all writes or derivation.
JSON keyset reads are bounded by the 5,000-item input (D1 may scan that bounded
JSON array); Reader uses indexed `(version_id, ordinal)` pagination. SQL count
for the tested successful 25-row step is 49 including authentication/cleanup
and the final job read. This leaves little statement headroom; default remains 10.

Reproduce: `npm test`; inspect ignored `.local/local-report.json` for real local
D1 metrics, logical database bytes (`page_count * page_size`, not just the WAL
main-file size), export bytes and stage wall times. Measure both 10/25-row batches
before increasing the default. The native SQLite unit-test wrapper does not
provide D1 billing metrics and is not used as production usage evidence.

Before deployment, in an owner-authorized isolated Cloudflare environment:

1. Capture Workers Logs/Analytics CPU and wall time for 10/25 rows (P50/P95),
   plus memory if available. Include HMAC, hashing, validation and response cost.
2. Sum D1 metadata for **all** invocations, auth, Reader and indexes; measure
   fetch/parse separately. Budget failed batches and resumed verification.
3. Query storage and retained immutable versions; set explicit retention only
   after backup/restore verification (there is no delete-old-versions job here).
4. Compare actual use with the account's current Workers/D1 free quotas and CPU
   limits before enabling public traffic. Do not assume this local build fits a
   free CPU budget. Refuse automatic paid upgrades; request owner approval first.
5. Estimate monthly cost from measured daily invocations, reads, writes, storage,
   retention and encrypted backup size using current official pricing:
   https://developers.cloudflare.com/workers/platform/pricing/
   https://developers.cloudflare.com/d1/platform/pricing/

No Cloudflare resource was created and no billable service was enabled in this
phase. Current pricing pages could not be fetched from the execution proxy;
no unverified price/allowance is presented as a quoted current rate.

## Next phase — minimum separate owner authorization

- Owner's Cloudflare account ID and permission to create **one isolated test D1**
  and deploy **one independent test Worker**; narrowly scoped Worker deployment
  and D1 permissions, never access to the Premium/V2 production databases.
- Owner-injected, separate admin/read HMAC secrets and a separately held backup
  encryption key; private backup destination under owner control.
- Explicit approval for a tiny real write/readback/resource test in that new
  environment, followed by immutable publication and isolated restoration.
- Verify official data-use/redistribution terms before offering a commercial API.
- No production deployment, Cron, paid plan, Sites cutover or member migration is
  included or implied. Sites and all existing paused schedules remain unchanged.

## Host compatibility

Node >=24 and the root repository dependencies are required. `npm run typecheck`
invokes TypeScript through Node and does not depend on a POSIX `.bin` shim.
`db:migrate`, `dev`, `build`, and command-guard tests still require Bash.
The private backup store also requires POSIX UID/permissions, no-follow file opens
and directory fsync. **Native Windows end-to-end backup/restore is not supported
or tested**; Git Bash alone does not supply Node's missing `process.getuid()`.
Use Linux or a Linux Node installation inside WSL2 for the complete test workflow.
No Windows security checks have been relaxed.

The shell wrapper remains a local convenience guard, not a Cloudflare IAM boundary.
Direct Wrangler invocation can bypass it; no deployment rights are implied by an
offline check. Test service/fetch/fixture flags, public routes and Cron stay disabled.

## Offline disabled-test deployment plan (Phase 2F-2)

After reviewing/committing authorized changes, run from a clean Git checkout:

```sh
npm run prepare:test:deployment -- --env test
```

Windows PowerShell: `.\scripts\prepare-test-deployment.ps1 -Environment test`.
Both use one Node core with no Wrangler/auth/remote operation, no dirty-worktree
override and no deploy shortcut. Unknown configuration options fail closed.
`offlineReady` never enables `deploymentReady`; generated plans/bundles are ignored.
See `PHASE2F-2.md` for the fixed target, checks, platform limits and separately
authorized first-disabled-deployment checklist (no previous version to roll back).
