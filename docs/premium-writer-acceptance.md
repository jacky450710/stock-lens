# Premium V2.5B owner acceptance — schedule remains paused

This is an operational verification procedure, not proof that production passed.
Do NOT enable the Automation from local tests, build success or deployment alone.

## 1. Read-only prerequisite

Confirm through Sites that the deployed Premium Source is
`appgprj_6ac7d3e5dd448191a733e606cae4b7b2`, that its owner-private access is
unchanged, and record the actual saved version/commit and current Worker logs.
The destination is `appgprj_6ac832f53dc48191aba115ae4ad6a064`.
Never use either original V2 ID. No new D1 schema/service is needed.

Open the Premium Source in an environment that can reach its real URL and sign
in as the Site owner. Using its browser developer console:

```js
const {writerAdmin}=await import('/writer-verification.js');
await writerAdmin.status();
await writerAdmin.prepare('price:TPEx');
```

These calls are read-only. They require release `premium-writer-v25b-1`, confirm
`historyReplayEnabled: false`, and download the checkpoint/active-pointer backup.
Save that file. If a job is active/interrupted, stop; do not override its lease.
No token/password is pasted into this procedure. The helper never reads cookies.

## 2. Controlled real-data smoke and rollback

Only after saving the backup and confirming that no other operator is updating:

```js
await writerAdmin.verify({acknowledgeBackup:true,rollbackAfter:true});
```

The bounded procedure uses FIVE actual official-source records, not fixtures.
It may advance verified closed-date checkpoints, then executes Fetch, Validate
and one Write in separate requests (maximum 12 calls; concurrency 1). It stops on
source timeout, retry, 1102, an unexpected state or a publication boundary.
It never publishes a partial market or rewrites the completed TWSE 1,244 rows.
If TPEx cannot be fetched, the result is blocked, not pass. After diagnosis an
available genuinely missing institutional day may be selected in prepare().

The server reads the committed D1 chunk, verifies its SHA-256 and record count,
replays the identical INSERT with DO NOTHING, requires zero changes, and checks
that both the dataset checkpoint and trusted pointer stayed unchanged. The proof
is retained as `premium-verification:<dataset>` in the existing jobs table and
is downloaded locally. It is not a publication or replication certificate.

Default rollback deletes only that matching unpublished generation and its
private spool. It refuses an active/changed/already-published job or a changed
trusted-pointer backup. It never restores/deletes a public snapshot, official
history, membership record, session or quota. Verified closed-day progress is
retained. If interrupted after a candidate is written, inspect the saved backup
and run `writerAdmin.rollback()` from the same console before other work starts.

Inspect native Worker logs for these requests: record request IDs, CPU time,
wall time, outcome and memory if actually available. A helper wall timer is NOT
Cloudflare CPU/memory telemetry. Any 1102 immediately stops acceptance; do not
retry the same work. If memory metrics are unavailable, record unavailable.

## 3. Actual recovery and publication (separate gate)

After the staged smoke and native logs pass, use the existing authenticated
`POST /internal/data-update` control operation, one request/step, without override
flags. Suggested order: price:TPEx, institutional:TWSE, institutional:TPEx, etf,
derived:market. Each dataset has an independent checkpoint. Repeat only while
progress advances, with a finite time/call budget; stop on retry/blocked states.
Never submit an entire market array. Do not replay completed price:TWSE.

Per-row batch size is pinned for an in-flight job. A job created after smoke
rollback defaults to 25; no 100-row operation is enabled. Source Fetch is one
market/date, 2MB response cap; the private input spool is at most 24 chunks of
64KB. Row writes are one chunk, institutional upserts at most 25 by default,
header assembly at most four chunks, replication at most four chunks. Summary
and heatmap preparation do not write their old monolithic snapshot; publication
uses the staged writer. 20-day historical replay remains explicitly disabled.
Do not treat retained historical derived views as newly rebuilt results.

Require the source published date, full record count and final checksum, then
incremental Locked replication. Destination verification requires matching source
version/date/count, chunk-chain checksum, persisted cursor and real readback.
ETF source dates remain independent from the date its retry queue was processed.
A publication validation failure retains the old trusted pointer.

## 4. Re-enable only after all proofs exist

The existing schedule is ChatGPT Automation
`Automation_d1ade84cda688191ac1e8ef33e5db026`:
`Stock Lens Premium 每日盤後更新與雙站同步`, Asia/Taipei 16:00/17:00/19:00.
It is NOT an already-registered Cloudflare Cron. Do not create another task.
The run-now tool only supports enabled tasks; do not enable this paused task
merely to obtain a smoke run.

After real smoke + no 1102 + checkpoint continuation + official publication +
Locked checksum/readback all pass, an authorized operator may enable this exact
existing task in ChatGPT Tasks (or the corresponding authorized Automation update
operation). Read back `is_enabled=true`, the unchanged timing, and the next run.
Then inspect an actual execution and dataset progress; enabled metadata alone
is not execution proof. Any unmet gate means keep paused and report the exact
blocked dataset/date/stage. Do not alter CORS/auth/site access to work around a
Codex network-policy 403.
