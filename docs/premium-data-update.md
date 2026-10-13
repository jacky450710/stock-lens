# Premium V2.4 unattended data updates

Only the two Premium Sites are update targets. V2 Sites and membership data must
never be deployed, exported or written by this workflow. The existing D1
`market_snapshot_jobs` stores small checkpoints; no migration/reset is required.

## Unattended writer

The Sites owner confirms owner-private access and sets `DATA_JOB_OWNER_PRIVATE=1`
in protected runtime configuration. Each run obtains its own Site's service token
through Sites `get_site`; send it only to that same Site in
`OAI-Sites-Authorization: Bearer ...`. Do not save or log tokens. Signed-in Locked
browser requests also need the existing membership administrator role.

- `GET /internal/data-update`: detailed persisted state.
- `POST /internal/data-update`, JSON `{}`: one bounded due dataset step.
- Optional `dataset` selects one configured dataset; optional `startDate` resumes
  a bounded historical interval. It cannot exceed the completed-date fence.
- Normal browser refresh gets an immediate 202 via `/api/data-refresh`; the Worker
  retains the current trusted snapshot while running one leased step.

Call the writer sequentially (never in parallel) until `caught-up`, or a maximum
of 120 steps per run. Retry datasets are skipped until their recorded retry time;
do not busy-loop on a failed source or on an `already-running` lease. Read status
afterward and report actual effective dates and errors. Source fetch failures
must not be called successful completion.

The producer is Premium Unlocked. It updates a single market date or ETF batch
per step. TWSE, TPEx, TWSE institutional, TPEx institutional, derived views and ETF
have separate leases, cursors, success times and exponentially backed-off retries.
Old official sessions are reused. A no-data response is checked against the
official calendar; an ordinary unpublished session remains retryable. Derived
views read D1 and never fetch a 34-day all-market history in a browser request.

After producer work, run the same writer on Premium Locked. Protected runtime
`PREMIUM_DATA_UPSTREAM`, `PREMIUM_DATA_DISPATCH_TOKEN` and
`PREMIUM_DATA_SYNC_KEY` configure the signed, paginated replication channel.
The source only exports a fixed allowlist of already-published public-market
snapshots. Destination publication revalidates every generation. Newer local
data is retained; per-key markers and a completed watermark make sync idempotent.
Only institutional and ETF market tables are materialized from accepted public
snapshots. Passwords, sessions, members, quota and audit tables are excluded.

## Schedule

One linked Sites cloud task, Asia/Taipei, at 16:00, 17:00 and 19:00 daily.
Always check the Site's linked automations before registration to avoid duplicate
schedules. A saved schedule is not proof of a completed update. Run it once with
the supported task run-now control and inspect its execution plus production D1
checkpoint readback. Worker `scheduled` remains an optional bounded entrypoint;
declaring a handler alone does not register a platform trigger.

## Verification

`node tests/premium-v24.test.mjs` and `node tests/snapshot-write.test.mjs` cover
recovery, verified non-trading days, per-market failures, locks, retry, trusted
publication, signed D1 replication, idempotency and request deduplication.
Premium Locked additionally runs `node tests/premium-admin.test.mjs` to protect
the existing administrator and membership guards.

`node scripts/benchmark-premium-v24.mjs <before-commit>` measures identical local
snapshot reads, with explicitly emulated 20ms D1 roundtrips. It is not browser or
production P50/P95. Production measurements must distinguish successful reads
from canceled requests, memory-limit failures and platform network denial.
