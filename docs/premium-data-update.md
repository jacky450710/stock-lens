# Premium V2.5: bounded unattended update protocol

Only Premium Unlocked `appgprj_6ac7d3e5dd448191a733e606cae4b7b2` and Premium Locked
`appgprj_6ac832f53dc48191aba115ae4ad6a064` are targets. Never write/deploy original
V2 sites, membership tables, roles, sessions or trial quota. No schema migration,
new billable service or second schedule is required.

## Incident evidence and deployment gate

The 2026-10-14 failing source route was POST `/internal/data-update` (2-byte
request). The last recorded invocation was canceled after 44,014ms wall time,
2,074ms CPU. The available logs do not expose memory, a specific resource-limit
outcome, or SQL totals. These measurements do not prove CPU vs memory exhaustion.
The active source lease identifies `derived:market`; its old invocation combined
summary, heatmap, 20-session replay and star-map generation. Source timeouts are
separate failures. Do not retry the old large operation.

The existing linked Automation `Stock Lens Premium 每日盤後更新與雙站同步`
remains PAUSED until a deployed-writer real-data write, publication, destination
readback and replication smoke test all pass. Local tests/build/deploy alone do
not qualify. Worker `scheduled` is only an optional bounded handler; it is NOT a
registered Cloudflare Cron. Do not create a duplicate schedule or claim recovery
from a saved schedule. Keep 16:00, 17:00, 19:00 Asia/Taipei on the existing task.

## Authentication and invocation

Confirm both Sites are still owner-private through Sites get_site. Obtain each
Site's service token through get_site and send it ONLY to that same Site in
OAI-Sites-Authorization. Never print/persist tokens. Signed-in Locked visitors
must additionally pass the existing server-side membership administrator guard.

GET `/internal/data-update` returns sanitized detailed progress. POST accepts only
a small control object: `{}` or `{ "dataset": "price:TWSE" }`. No market arrays
are accepted from the browser. Datasets: price:TWSE, price:TPEx,
institutional:TWSE, institutional:TPEx, etf, derived:market, replication.
`startDate` is bounded by the existing completed-date/official-calendar fence.
`batchSize` defaults to 25, is at most 50; 100 is not enabled. Concurrency is 1.

One POST executes ONE persisted stage, then returns. Never loop batches inside
one HTTP invocation. States remain in the existing `market_snapshot_jobs` rows
with the v24 IDs to preserve completed dates and replication watermarks.

- Fetch: reuse a published day, or fetch/normalize ONE official market/date.
  Manual redirects stop TPEx /errors redirect loops. Responses are streamed with
  a 2MB byte cap; the untrusted durable spool is capped at 1.5MB/3,000 rows.
  The spool uses bounded snapshot storage, never a published market key.
- Validate: resolve official previous references from saved days; validate up to
  25 rows and checkpoint the pending digest. No missing-to-zero conversion.
- Write: write ONE verified row chunk, SHA-256 readback, checkpoint cursor. A
  committed chunk replay is skipped; an inconsistent replay fails closed.
- Publish: verify all batch hashes/counts, then run the existing integrity AND
  publication gates against the trusted generation. CAS switches the pointer
  only after success. A failed candidate leaves the old pointer intact.
- Institutional materialization: a separate invocation upserts at most 25 rows
  and compares all accounting fields on readback. Unchanged rows are not updated.
  The combined institutional view uses its own staged publication afterward.
- Replicate: signed v25 manifest, then at most FOUR persisted chunks per request,
  then publication in a separate invocation, then bounded materialization. The
  legacy whole-snapshot export protocol returns 409. Membership is not exported.
  Existing unchanged markers/watermarks are retained. Source-version changes
  restart only the incremental pass, not all history. Oversize generations fail
  closed rather than causing a large new POST.
- Derive: summary and heatmap are separate invocations. Prices drive the join;
  absent institutional values stay null. Independent dates/completeness remain
  explicit. Full-market history is retained while TWSE/TPEx dependencies differ.
  The unsafe monolithic historical replay is disabled: it must not be resumed
  merely because one current dataset has caught up. The remaining historical
  replay partitioning gate is reported as a blocker, not completed derivation.

## Locks, retry and resource circuit

A dataset/date uses one existing D1 lease. Atomic claims preserve the CURRENT
checkpoint, not a stale caller copy. The running stage is persisted BEFORE work.
An expired running invocation becomes resource_exceeded/requires-review rather
than blindly replaying an operation whose 1102 could not be caught by JavaScript.
Publication checks the active lease and the trusted generation CAS.

1102/resource-exceeded errors never use timeout retry. Preserve cursor/digest,
stop the dataset and report its stage/batch. A protected `recoverInterrupted`
request requires a new verified writer release; changing batch size alone is insufficient;
never automatically send the same failing payload again. Do not auto-resume the
Automation while this production safety gate is unverified.

Transient source timeouts/429/5xx use exponential backoff, at most three attempts
per recovery window before waiting one day. TWSE and TPEx have independent jobs.
Validation failures require diagnosis. An unavailable source never clears the
trusted snapshot. Closed sessions use the official calendar, not weekdays alone.

ETF processing refreshes at most ONE of the existing hot ten per invocation.
A complete pair whose effective date is before the requested date remains a
trusted OLD pair, with a pending/retry status; the processing date is never
reported as the holdings date. An ETF 1102 is circuit-broken without retrying.

## Cloud-task run budget

Only after production eligibility is explicitly verified, use the EXISTING
Automation. Execute source control POSTs sequentially, maximum 120 invocations
per run; then destination replication sequentially, maximum 120 invocations.
Leave unfinished cursors for the next invocation/run. Never loop on an error,
resource_exceeded, blocked_validation, blocked_dependency, already-running or
retry-scheduled response. Continue unrelated due datasets, then report the true
remaining dates and pending batches. Do not weaken a gate or force a stale date.
Read back status and native production D1 after controlled smoke/repair. If
Codex network policy blocks the Site, keep the schedule paused and report the
missing production write/publish/replication proof. Do not change CORS or access.

## Focused verification

`node tests/premium-v25.test.mjs`: staged writes, integrity retention, lease
fencing, interrupt circuit, source timeout isolation, signed chunk replication,
readback, ETF effective dates and scheduler eligibility.
`node tests/snapshot-write.test.mjs`: existing snapshot publication invariants.
`node scripts/benchmark-premium-v25.mjs`: LOCAL SQLite 25/50-row timings/CPU/heap,
explicitly not production Worker resource metrics. Skip 100 until real Worker
headroom is measured. Do not run the unrelated full-site regression.
