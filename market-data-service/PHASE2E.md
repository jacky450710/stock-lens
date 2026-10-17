# Phase 2E — pre-remote-write local safety repair (2026-10-17)

Baseline: `a712a1d969ea9d178b076b68913269de6b98fa55` on
`feature/stock-lens-market-test-config`. Only this service is changed.

## Lease and transaction boundary

- Acquisition is a single conditional UPDATE with RETURNING, database `unixepoch()`
  and a terminal-stage exclusion. Renewing or replaying an old token is not allowed.
- Fetch attempt reservation/result, quote inserts, checkpoint/sealing, verify, publish,
  error transitions and cleanup all require the current token and unexpired lease.
- `fencedBatch` checks the lease at transaction entry, before state-write assertions
  and at exit. Required state changes must affect exactly one row: SQL CHECK failures
  abort/roll back the **whole D1 batch**, rather than discovering a partial publish in JS.
- Quote inserts permit 0 (same-row replay) or 1 change; exact payload/ordinal/hash
  readback remains mandatory before checkpoint advancement. Duplicates with different
  content are corruption, never an overwrite.
- Expired/token-lost workers return `LEASE_LOST` without writing a successor's failed
  state, last_error, metrics or lease. A zero state-write count with a valid lease is
  `STATE_WRITE_COUNT_INVALID`, not evidence of lease loss.
- Creation has no pre-existing lease. Unique job IDs plus `one_active_job` are the
  database arbitration boundary; version+job creation and row-count assertions share
  one atomic transaction. Concurrent same-key creators join the winner only if the
  request hash matches. Different-key same-date creators get `JOB_ALREADY_ACTIVE`;
  the losing transaction leaves no orphan version.

## Minimal schema addition

`0002_transaction_guards.sql` adds one empty SQL assertion table. It stores no market
data, credentials or lease secrets. Assertions insert/delete its one row in the same
transaction; rollback also removes it. Market columns, immutable triggers and meaning
are unchanged. The table is part of backup schema/empty-count reconciliation.

Only fresh in-memory SQLite and isolated Wrangler **local** D1 apply migrations in
this phase. Remote migration is **not run** and requires separate authorization.
A future operator must apply both 0001/0002 on the independently verified test D1
before enabling this code. An absent assertion table fails closed. Do not enable a
writer against a partially migrated DB. Code rollback can leave the unused empty
table in place; it must not remove published data or weaken immutable triggers.

The local encrypted SQL manifest protocol is now `stock-lens-local-sql-backup-v2`
because its strict schema allowlist includes the assertion table. Older four-table
v1 fixture archives require the baseline v1 restore utility; this code rejects them
instead of silently restoring a DB unable to run fenced transactions. No production
archive was exported, changed or restored.

## Source error policy

One request fetches one TWSE date, at most one exact-official-origin/path redirect,
10-second timeout and <=2 MB. Missing/foreign/error-page redirects, repeated redirects,
HTML, malformed JSON and wrong disclosure dates are rejected.

Timeout/network, HTTP 429 and 5xx keep the fetch checkpoint with a persisted maximum
of three attempts and 30/60/120-second backoff. There is no in-request retry loop.
The next invocation after exhaustion records `FETCH_RETRY_EXHAUSTED` as terminal
failed; terminal steps are skipped. Disabled-fetch/backoff errors do not consume an
extra attempt. Invalid source data is terminal. Resource-exceeded jobs retain their
checkpoint and stop; host-terminated 1102 still requires an external driver to stop.

No dated trusted prior reference is added: previous close and changes remain null,
publication completeness remains **partial**, and Reader preserves that status.

## Reproducible local verification

Use Linux/WSL2 with Linux Node >=24 and installed root dependencies.

```sh
cd market-data-service
npm run typecheck
npm run config:test
npm run preflight:test
npm run build:test:dry
npm test
```

`build:test:dry` is offline esbuild, not `wrangler deploy`, including not a Wrangler
dry-run deployment command. Integration consumes `.build/test/index.mjs`.

New deterministic tests pause a specific batch before it starts, expire the lease,
run a successor, then resume the old request. They cover fetch result, quote write,
write checkpoint, verify and publish, token replacement, expiry without takeover,
expiry inside a publish transaction, zero changed completion row, duplicate publish,
concurrent create and partial SQL interruption. No timing-based sleeps determine the
interleaving. Source tests use clearly labeled mocked responses; they do not claim
a fresh official fetch or a remote write.

Native Windows boundaries are in README. Command guards, disabled flags, target
IDs and no-Cron configuration are unchanged; tests explicitly recheck them.

## Evidence and remaining boundaries

This phase reruns local focused tests, real local workerd/D1 integration, typecheck,
config/preflight and offline build. The integration restarts workerd after the first
batch, resumes the real local D1 checkpoint, checks Reader, encrypts a stopped-writer
SQL export and restores/reconciles schema/counts/hashes in new SQLite. It also verifies
the assertion table is empty. Keys are ephemeral, fixture archives remain ignored.

Remote account/D1/name ownership remains **owner-reported**, not API verified.
No remote deployment, migration, write, Secrets/OAuth change, Cron, Premium/V2 or
member data operation is performed. Remote CPU/memory and 1102 safety remain unverified.
Local wall time is not CPU. Local success cannot authorize a remote writer.

### Actual rerun results

- Typecheck, config validation, offline preflight and offline esbuild: pass.
- Full service-local suite: **46/46 pass** (36 core/fencing/source tests,
  9 config/guard tests, 1 real local Wrangler integration). All rerun this phase.
- First integration invocation was blocked by sandbox loopback restrictions.
  It passed after enabling local networking permission; no remote D1 was contacted.
- Integration: 63 fixture records, restart/resume, 242,530-byte SQL, 8 encrypted
  chunks, fresh SQLite schema/count/hash reconciliation and immutable triggers pass.
- Successful 25-row write: 44 metered SQL statements; 49 including four auth
  statements and the final job read. Measured write wall times: 38/28/21 ms
  (last step has 13 rows). Default remains 10; max remains 25.
- CPU/memory: not measured. Current Cloudflare Free quota suitability: not certified.
- Previous Phase 1 official HTTP 200 is historical only; no fresh official source
  fetch or official-data write was run in this phase. Source fault tests are mocks.
- Remote deployment/migration/write, Cron, OAuth and secret changes: not run.
