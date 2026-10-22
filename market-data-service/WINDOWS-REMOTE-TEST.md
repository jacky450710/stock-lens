> Current policy: do not rerun this legacy Windows procedure to debug program
> errors. Preserve completed migrations and `.local`. Use the credential-free
> Linux/Windows CI and protected cloud preflight described in
> [CI rollout](docs/CI-ROLLOUT.md). No new ZIP, login, keys or diagnostics requested.

# Windows remote test deployment — existing independent D1 only

This is an owner-run remote procedure, not a claim of completed deployment.
Your existing Wrangler OAuth login and D1/bookmark verification are reused.
Do not log in again or send any token. Node **24+**, npm, Windows PowerShell 5.1
and curl are required. No Python or Bash. All commands below run from
`market-data-service/` unless stated otherwise.

Only authorized targets:

| Resource | Fixed identifier |
|---|---|
| Account | `f3daff96c8ef17ca3dc70c3ef051546e` |
| Worker | `stock-lens-market-data-test` |
| D1 | `stock-lens-market-test` |
| D1 ID | `bdcfcca3-b13e-4fd4-95aa-62d370a53565` |
| Binding | `MARKET_DB` |

The new `wrangler.remote-test.jsonc` is separate from the original local-only
configuration and wrappers; those guards are unchanged. The test Worker gets a
workers.dev hostname, but **every API requires HMAC**, including the Reader.
Opening it anonymously must return 401 (or 503 while disabled), not market data.
No Sites resource, membership DB, Premium token or Fugle key is used.

## 1. Obtain this branch and preflight

From the repository root, install its locked dependencies without lifecycle hooks:

```powershell
npm ci --ignore-scripts
cd market-data-service
node scripts/remote-test-ops.mjs preflight --env test
node scripts/build-test-local.mjs
```

Use branch `feature/market-remote-test-deployment`. A ZIP of that GitHub branch
also works; Git is not needed to run these commands. Preflight is offline and
checks the exact account, Worker and D1, no extra resources, flags all 0, Cron
empty, no routes/domains/build hooks. It does not repeat your D1 identity query.
The operation wrapper always supplies the exact config and `--env test`. It uses
Wrangler **4.151.2** through a directly executed, version-verified CLI in
`tooling/node_modules/wrangler`. Its separate lockfile avoids the root 4.92.0
package and PATH/`.cmd`/npm-exec resolution. If missing, the wrapper performs one
bounded local `npm ci --prefix tooling`; this does not log in, rotate credentials
or call Cloudflare. Mismatched installations fail closed. OAuth storage is retained.
Stop on any error; no step retries itself.

## 2. Backup the independent test D1, then explicitly migrate

```powershell
node scripts/remote-test-ops.mjs backup --env test
node scripts/remote-test-ops.mjs migrate --env test
```

`backup` is read-only remotely. It checks test schema names against the public
market/auth-metadata allowlist, stops on unknown tables, exports SQL, restores it
to a **new local SQLite file**, checks integrity/FKs/counts and preserves missing
index/trigger DDL. It encrypts the SQL with Windows **CurrentUser DPAPI**, decrypts
to verify the byte hash, then removes temporary plaintext and the test SQLite.
Prior encrypted backups are never overwritten. Keep ignored `.local/remote-test/`
private and on this Windows account; DPAPI is not a portable password backup.
Stop if another process is writing this test database during export. This is not
a cross-table backup guarantee for Sites, and does not execute Time Travel restore.

`migrate` is a **separate remote write**: only `0001_market.sql` and
`0002_transaction_guards.sql` in this branch, against the fixed test D1. It requires
a fresh successful backup receipt (within 30 minutes). Review Wrangler's pending
migration list and confirmation. If unexpected migrations appear, cancel.
No deploy command automatically applies migrations. No restore is performed.

## 3. Deploy disabled, set NEW test keys, enable

```powershell
node scripts/remote-test-ops.mjs deploy-disabled --env test
node scripts/remote-test-ops.mjs secrets --env test
node scripts/remote-test-ops.mjs enable --env test
```

`deploy-disabled` creates/updates only the named test Worker with flags 0 and
Cron empty. `secrets` uses the official Wrangler hidden prompts for `ADMIN_KEY`
and `READER_KEY`. Generate two **different**, random, at least 32-character test
keys in your password manager and keep them there. Never reuse any old token/key,
put keys on a command line, or send them to chat. The wrapper never reads them.
`enable` requires the reviewed migration receipt; it enables official fetch and
authenticated requests, keeps fixtures off and Cron empty. No job starts merely
because the Worker is deployed. Secret values are not in either config file.

Copy the **actual workers.dev URL printed by Wrangler**, then set:

```powershell
$WorkerUrl = Read-Host 'Paste only the actual HTTPS Worker URL (not a key)'
```

No hostname or deployment success is assumed by this document.

## 4. One real TWSE day; authenticated Reader and repeat check

```powershell
.\scripts\verify-remote-test.ps1 -Mode update -Url $WorkerUrl -Date 2026-10-20
.\scripts\verify-remote-test.ps1 -Mode update -Url $WorkerUrl -Date 2026-10-20
```

Each invocation asks for the two NEW test keys with hidden local prompts. They
travel only through process memory/stdin to this local Node tool, then in HMAC
signatures to the exact test Worker; no key values are sent in URLs or saved.
The first invocation creates one date-specific idempotent job and advances at most
200 HTTP steps with 25-row batches. It stops immediately on any HTTP error,
timeout, rate limit or validation failure; it does not retry a failed source.
It uses the existing TWSE adapter to fetch that official day in the Worker.

The existing Reader checks every row SHA-256, ordinal, total and final root hash.
The receipt shows **actual** HTTP statuses, date, generation, record count, root
hash, partial status and verification time. Expect the previously verified scope
of 1243 only if this actual official response matches; do not hardcode that count.
Second invocation uses the same date idempotency key, should report zero job
steps and the same generation/root/count. Authentication nonce/rate bookkeeping
still writes test auth metadata: "zero job rewrites" does not mean zero SQL writes.
Receipts stay in `.local/remote-test/reader-2026-10-20.json`; they contain no quotes
or secrets. An authenticated Reader path is `/v1/snapshot?key=official-price-day:TWSE:2026-10-20`.
That URL alone is deliberately insufficient without HMAC headers.
If Windows marks the downloaded `.ps1` as blocked, review it first and use
`Unblock-File .\scripts\verify-remote-test.ps1`; do not change the machine's
execution policy or workspace permissions.

## 5. Runtime TPEx CSV checks (one request per explicit command)

```powershell
.\scripts\verify-remote-test.ps1 -Mode tpex -Url $WorkerUrl -Date 2026-10-20 -Kind price
.\scripts\verify-remote-test.ps1 -Mode tpex -Url $WorkerUrl -Date 2026-10-20 -Kind institutional
```

These reuse PR #9's official CSV URLs/parser, execute **from the deployed Worker**,
do not follow redirects or retry, and return safe status/date/schema/count evidence.
HTML, wrong dates or unsupported schema are rejected. Latest-only CSV cannot be
relabeled as historical 10/20; if it has moved on, report DATE_UNAVAILABLE instead.
No TPEx snapshot is written or published. Institutional schema success is not a
full accounting/integrity gate; output explicitly says publishEligible=false.

## 6. Controlled test schedule (optional, not production Cron)

For an unpublished completed day, queue one job without fetching, then enable
the temporary test schedule:

```powershell
.\scripts\verify-remote-test.ps1 -Mode queue -Url $WorkerUrl -Date YYYY-MM-DD
node scripts/remote-test-ops.mjs cron-enable --env test
```

One Cron event per minute advances **one** existing official job step, max 25 rows.
It never creates another date, replays history, or retries within an event. SQL
work stops after **15 minutes** even if the trigger remains registered. A complete
1243-row job needs more than 15 ticks: this short window tests checkpoint progress,
not a full daily updater. Use the update command to finish the queued day, then:

```powershell
node scripts/remote-test-ops.mjs cron-stop --env test
```

`cron-stop` removes the trigger while keeping the authenticated service enabled.
Inspect the actual Cloudflare scheduled-event logs and before/after job cursor;
manual `-Mode tick` tests the same bounded handler but is **not proof of Cron**.
The expiring guard prevents database work after timeout; still run cron-stop to
remove idle invocations. This is NOT automatic creation of daily production jobs.

## Stop / rollback

```powershell
node scripts/remote-test-ops.mjs disable --env test
```

This redeploys only the test Worker with all flags 0 and Cron empty; it does not
delete or clear D1, revert data, or touch any Sites settings. On 401/403/429, 1102,
date/checksum/row mismatch, unknown tables or failed backup: stop. Never repeat
the same limited request or automatically clear a failed job. No automatic
Time Travel restore/import command is provided. A data restore needs a separately
reviewed test-only operation using the retained backup and exact target.

## Moving apps later

Both apps must consume the same published service version; no second ledger.
Needed: scoped server-side Reader key and actual Reader origin, a transport
adapter to this independent HMAC protocol, precise Site authorization, and
runtime member/fail-closed/no-charge-on-source-error verification. Keep
LOCKED_V2_MARKET_READS_ENABLED=0 until then. Do not copy Writer/Admin keys into
either app. Neither Sites Source nor old member data is changed by these steps.

## Verification status in Codex

Only new local policy/scheduler/TPEx safety tests, typecheck, syntax checks and
offline bundle were run. No Cloudflare API attempt was repeated. Windows native
DPAPI, interactive key prompts, remote migrations/deployment/Reader and real Cron
remain **owner execution required**, not passed. No actual Worker URL exists from
this task until Wrangler reports a successful deployment.


## PR #12 backup repair — continue in the existing Windows folder

Do not repeat login, Node installation, preflight, build or the manual D1 query.
The prior generic error discarded the failing stage and exit details. That old
message cannot establish whether the failure was runtime startup, auth, schema
query or export; an empty result alone is not evidence of an export failure.

Only two runtime files need updating: `scripts/remote-test-ops.mjs` and
`scripts/remote-backup-runtime.mjs` (new). If this is a Git checkout on the PR #12
branch, `git pull --ff-only` updates them. For the existing downloaded ZIP folder,
use the two pinned raw-file URLs and checksums supplied in the delivery message;
no complete project download or npm reinstall is required.

Then run:

```powershell
Set-Location 'C:\StockLens\stock-lens-feature-market-remote-test-deployment\market-data-service'
node scripts/remote-test-ops.mjs backup --env test
```

The wrapper verifies the actual CLI version offline, then reports only operation
stage, exit code, signal and a safe error class. It captures Wrangler export output
so signed download URLs and raw error bodies are not printed/saved. The official
export confirmation is acknowledged by the explicit backup action on this fixed
test target; export can temporarily pause test-D1 queries. No D1 data is written.
No automatic retry or package download is performed. If the pinned version is
not in the existing npm cache, it reports PINNED_WRANGLER_NOT_CACHED and stops;
this does not mean OAuth expired, and no login should be repeated.

A successful `results: []` is valid before migration. The official export command
must still succeed and create its real output file. A real zero-byte SQL file
(or one containing only D1 internal metadata) can restore an empty logical user
schema. No fake table, SELECT, migration or fabricated export file is generated.
Schema is rechecked after export; unexpected/missing user objects stop the run.
DPAPI uses terminating PowerShell errors, requires nonempty ciphertext, decrypts
and verifies the exact SQL hash, including the legitimate zero-byte case.

Success receipt requires all of:
- protocol `stock-lens-test-backup-v2`
- exportVerified, schemaUnchanged, dpapiReadback: true
- localRestore: pass
- exact test account/database, current receipt and matching encrypted-file hash

An empty test database additionally reports `emptyUserSchema: true`, `counts: {}`.
It does not claim a remote Time Travel restore or a physical Sites D1 backup.
Old/incomplete receipts never authorize migration.

Only after backup exits with code 0 and the verified receipt, proceed (stop on
any failure):

```powershell
node scripts/remote-test-ops.mjs migrate --env test
node scripts/remote-test-ops.mjs deploy-disabled --env test
node scripts/remote-test-ops.mjs secrets --env test
node scripts/remote-test-ops.mjs enable --env test
```

If backup still fails, share only the `remote_test_operation_failed` JSON
(stage/exitCode/errorClass), not raw logs, cookies, signed URLs or credentials.
This is the minimum new evidence required to identify the actual Windows
failure; do not repeat the earlier manual query.

Eight focused local tests cover sanitized failures, Windows argument boundaries,
successful empty object/array query envelopes, empty SQL, internal-only SQL, unexpected/missing schema, index reconstruction
and refusal of invalid backup receipts. Native Windows DPAPI and the actual
remote export/deployment remain to be verified on the owner's machine. Worker
code/config is unchanged by this repair; previous Worker builds were not rerun.

## Continue after successful backup + migrations (do NOT repeat them)

Owner has completed backup, isolated restore, DPAPI and both migrations with exit
code 0. Keep `.local/remote-test/migration-receipt.json` in place. It is used to
check the completed operation, not to request another migration or backup. If
missing/mismatched, the continuation stops; it never executes a migration.

New one-entry continuation (two additional files only):
`scripts/complete-remote-test.mjs` and `scripts/secure-test-input.mjs`.
The fd22bb2 scripts already installed are reused; do not reinstall dependencies,
repeat login, schema queries, backup or migration. Update the two new files and
`src/daily-update.ts`, `src/index.ts`, `src/types.ts` from the pinned delivery
commit so the actual deployed Worker includes the new bounded-update candidate.
For a ZIP checkout use the five pinned raw URLs in the delivery message. For a
Git checkout on this branch, `git pull --ff-only` is enough.

From the existing market-data-service directory:

```powershell
node scripts/complete-remote-test.mjs --env test
```

Read two new independent test keys from your password manager at hidden native
terminal prompts (once each; no PowerShell execution-policy change). They are bulk-configured on the exact test Worker via stdin, never
chat/argv/env/files. The entry performs only:

1. Disabled deployment of the fixed test Worker; no migration.
2. New test Secrets configuration, then enabled deployment.
3. Capture the actual Wrangler URL/version, rather than asking you to find it.
4. Anonymous Reader and Reader-to-Admin requests must return 401; otherwise the
   test service is disabled before any official fetch.
5. One explicit real TWSE 2026-10-20 job, bounded 25-row HTTP steps, verified
   published Reader root/count/date, then idempotent resume verification.
6. One runtime TPEx price CSV check; only if valid, one institutional CSV check.
   A rejected source is recorded as unavailable, not retried or published.
7. Print the actual URL/version/date/count/checksum and save a safe receipt in
   `.local/remote-test/deployment-completion.json`. No raw quote payload or key.

It stops on a failure without login/retry/restore/migration. If a later stage
fails, the already verified TWSE milestone is preserved in the receipt and safe
output. Cron is not enabled. Windows native execution and remote results cannot
be claimed before this command actually succeeds on the owner's machine.

### Normal-update candidate now in the independent Worker

`POST /admin/update-day` requires Admin HMAC and enabled official reads. It accepts
only the latest completed date; no historical replay, user-selected provider or
all-market loop. Each request advances at most one fenced 25-row job step. Existing
published versions are never overwritten. Failed/resource-exceeded jobs are not
silently replaced. This is the backend candidate for a controlled force-update
BFF, **not permission to expose Admin credentials to a browser or Reader**.

The daily scheduler reuses that same step only with `DAILY_UPDATE_ENABLED=1`, on
weekdays in the 16:00–19:59 Asia/Taipei window. Missing flags stay closed. Actual
exchange holidays/publication failures are rejected by the official adapter;
there is no invented zero-price snapshot. The first service still publishes TWSE
only and reports partial; TPEx runtime inspection is not TPEx persistence.
No daily flag or Cron is enabled by the continuation. Real daily Cron, TPEx
publication and application cutover need actual remote evidence first.

### Production approval boundary

No old Sites DB or member data is read/written, no Source key is copied, and
LOCKED_V2_MARKET_READS_ENABLED stays unchanged. The independent test backup/restore
is not recovery evidence for Sites Source. Source Writer, Source Cron and Source
Reader scope changes still require the owner's consolidated approval. The
independent single-day Reader is not a replacement for the full Premium stock
history/intraday/institutional/ETF contract; those cannot be fabricated from one
TWSE day. Until transport and full dataset coverage are verified, neither app
may be advertised as restored or switched to this service.
