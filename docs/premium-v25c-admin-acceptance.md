# Premium V2.5C — Jacky Admin verification

The phone entry is Premium Locked `/admin` → **資料更新診斷**.
Source is exclusively `appgprj_6ac7d3e5dd448191a733e606cae4b7b2`;
Locked is exclusively `appgprj_6ac832f53dc48191aba115ae4ad6a064`.
Original V2 Sites and their databases must not be used.

## Read-only first

Sign in with the existing database administrator account. The server checks the
session and administrator role for EVERY GET and POST. Normal users cannot call
the API. The browser receives neither the dispatch credential nor the sync key.
The Locked server contacts the fixed Source URL, using the existing dispatch
credential and a method/body/time-bound HMAC. Source responses must be signed.

Confirm Source Writer release, target Site/binding, trusted dates, checkpoints
and failure reasons. If Source cannot be reached or verified, its version/dates
remain unknown; local Locked dates are shown separately. Use **複製驗收結果**.
Schedule policy stays paused. The panel explicitly does not claim to query the
Automation live; check the existing task in ChatGPT Tasks for its actual status.

## Why the write button can be disabled

A protected Source runtime variable `PREMIUM_WRITER_SMOKE_BACKUP` must record an
ACTUAL operator-verified database backup, not a front-end checkbox. Its JSON has:

- `projectId`: the exact Premium Source ID above
- `backupId`: real backup/recovery reference (never fabricate one)
- `createdAt`, `expiresAt`: ISO timestamps, no future creation, maximum 24 hours
- `approved`: true, only after an authorized operator verifies recovery
- `rollback`: `isolated-unpublished-only`

This release does not create a database backup or populate that approval. Without
evidence, the production button intentionally remains disabled. No migration,
new service or billing is required by the tool. Existing running/interrupted or
resource-exceeded update work must also be reviewed; never reset it blindly.

## One controlled operation

After all server-side safety gates pass, Jacky may tap **安全驗收 5 筆** once.
An independent UUID and audit row are persisted BEFORE calling Source. Source
selects five real records from an existing complete, published official snapshot,
revalidates them, and uses the existing Writer for one private five-row batch.
The two Writer steps are explicit, fixed and bounded; its publish step is NEVER
called. No external market fetch, historical replay, derive, backfill or Locked
replication is started.

Each stage persists a separate diagnostic checkpoint with D1 readback. The test
reads the five-row D1 chunk, verifies its hash, checks duplicate INSERT makes zero
changes, then removes only its unpublished candidate/private input. The published
trusted pointer must stay unchanged. Failed/interrupted work is retained for
manual review. An expired lease alone does not authorize retry. The same UUID
returns its existing result; a backup approval can authorize only one operation.

CPU/memory/platform invocation wall time are not available to application code.
The panel labels its bounded-operation elapsed timer separately. Actual 1102
responses stop immediately; a lost response is unverified, never a success.
Check native platform logs when an operation is interrupted. No automatic retry
or schedule-enable action exists in this tool.

Even a complete five-row result verifies only staging/readback/cleanup. Trusted
publication and Locked incremental replication require separate acceptance.
Keep the existing Automation paused throughout this phase.
