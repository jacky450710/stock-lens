# Native Source updater — gated candidate

Source: appgprj_6ac7d3e5dd448191a733e606cae4b7b2. Existing DB binding, schema and Sites audience remain. No independent Cloudflare Worker, Actions dispatch, new Environment, ZIP/PowerShell or new schedule is part of this release.

## Implemented boundary

- POST /internal/source-update-step and POST /api/data-refresh invoke the same controller. Both are backend-only; browser Origin/Cookie requests are rejected. No legacy Admin/member/update/ETF/sync routes are reopened. scheduled() stays inert.
- Required default-off SOURCE_UPDATER_ENABLED=1, independent server-only SOURCE_UPDATER_SECRET, and SOURCE_UPDATER_RECOVERY_PROOF. These are candidate names, NOT configuration performed in this task. Existing Reader, remote Reader and sync keys are explicitly refused as updater keys. Do not place a signing secret in an Automation prompt, browser, URL or chat. A supported secure signing backend must be established before task activation; the old Automation cannot simply replay its old broad-token POST.
- HMAC binds exact Source identity, client source-native-task-v1, method, path, timestamp, nonce and exact body. Timestamp tolerance 30s, body at most 512 bytes / 2 seconds; nonces are unique in existing market_snapshot_jobs metadata. Maximum 120 accepted nonces/minute, bounded expiration cleanup. Incorrect auth/config/scope/recovery fails before DB use.
- The only request keys are dataset/date. Dataset is one of price:TWSE, price:TPEx, institutional:TWSE, institutional:TPEx. Date is at most 14 days old, no later than latest completed candidate. Fixed batch 25, one checkpoint/HTTP request. Target date is explicitly bounded to the controlled day; the old startDate-only behavior could otherwise keep targeting the present day and restart an earlier requested cursor indefinitely.
- AsyncLocalStorage supplies a request-local DB capability only after authentication/recovery gates. Other concurrent Reader requests still receive SELECT-only bindings. Mutation tables are only data_snapshots, data_snapshot_chunks, market_snapshot_jobs and institutional_daily_history; keys/dates/markets and checkpoint ownership are checked. No schema, member, Session, quota, valuation, revenue or ETF operations are admitted.
- Every data mutation is fenced with current token and D1's execution-time clock in the SAME D1 batch transaction. A 25-row materialization uses one fenced atomic batch, not 25 separate guard round trips. Old/expired owners cannot publish or complete jobs. Checkpoint changes must equal one.
- Fresh native-policy interrupted write/validate/header/publish checkpoints resume idempotently. Existing resource_exceeded or legacy interrupted jobs are not automatically reset. A committed publication whose response/checkpoint was lost is chain-verified and skipped without rewriting data/chunks/pointer.
- Per-step budget: 12s wall gate at SQL boundaries, at most 48 scoped SQL statements (+ nonce/cleanup = 50), max 128 returned records/query, max 25 writes in a materialization batch. Provider/JSON/spool/publication byte and row gates remain. These gates do not preempt a synchronous CPU burst or replace hosted CPU/memory measurement.

## Native published-data integration

Native Source publications newer than the retained remote pin take priority in quotes and heatmap; no fixed 10/20 date is advanced merely by the clock. Summary and full stock share these quotes. Historical K reads require every intervening stored official day or verified closure; missing days retain old history/indicator dates and do not generate a bar. Existing indicator functions recompute only from the validated series. Adjusted and 60m bars are not fabricated.

Native T86 snapshots drive the existing ranking view without writing an extra aggregate during a read. Prices join only on the identical institutional date; a TWSE/TPEx failure cannot relabel the other market or prevent its independently verified publication. TPEx acquisition remains unproven remotely; candidate code is not evidence of success.

Locked continues to use the existing HMAC Source Reader and Supabase member/quota service. The shared failure model marks failed native reads non-chargeable; no new member ledger is created.

## Actual local evidence and limits

- 32 focused Source tests, 9 Locked Reader/PostgreSQL tests pass. Source and Locked builds pass. Global typecheck retains baseline diagnostics; new updater/Reader modules have no diagnostics.
- Real retained TWSE 10/22: 1242 partial records, original officialDay + 25-row Writer + readback, no member records. Real retained TWSE T86 10/21: 1079 ordinary-stock rows under ORIGINAL normalizer scope (not the broader independent-engine count). TPEx failure is independently retained. Other fixtures used to exercise interruption/replay are explicitly synthetic.
- 331 local signed step invocations: maximum observed 338ms wall, 37 SQL statements, 52 returned chunk records/query. This is Node/isolated SQLite, NOT Cloudflare CPU, memory, billable rows-read or formal 1102 acceptance. Worker cpuMs/memoryBytes remain null.
- Existing Automation_d1ade84cda688191ac1e8ef33e5db026 is disabled; its retained Asia/Taipei 16/17/19 schedule was read-only checked. A task must drain finite, rate-aware checkpoints rather than call once and assume daily completion. No duplicate task was created or edited.

## Formal backup / recovery remains BLOCKED

Native tools expose binding/table overview and limited row pages, not a transactional SQL/schema/index export or restore operation. We confirmed the Source DB has both market and member tables. One public-market chunk page was inspected with no truncation on THAT page; this does not establish a complete consistent backup, schema capture or restore. No member rows were read/exported. No test D1/SQLite backup is substituted for Source DB.

SOURCE_UPDATER_RECOVERY_PROOF checks receipt format, Source/scope, frozen-writer capture, ciphertext/schema/content hashes, matching restored hash and <=24-hour validity. This is an operator-installed attestation gate; it DOES NOT itself create or verify a remote backup. Never populate it with test hashes or approved=true. Required actual proof: all touched market tables, schema/index/trigger identity, coherent pointers/chunks/jobs, encrypted retained copy, isolated restore, row/date/content reconciliation and approved scoped recovery procedure that leaves member tables untouched.

Without a supported Source consistent export/recovery path AND a secure trusted-task signer, do not enable the updater or alter the Automation. A disabled candidate deployment is allowed; production writing is not. Next formal approval is one controlled date/dataset smoke after those prerequisites, followed by actual Worker resource/readback acceptance. Only after success may the existing task be resumed. No production 1102 resolution, new market date, backup completion or daily update is claimed by this document.
