# Original update architecture and recovery — 2026-10-22 Asia/Taipei

## Actual retained operational evidence

Read-only lookup of Automation_d1ade84cda688191ac1e8ef33e5db026 on October 22 confirms disabled state and the existing Asia/Taipei schedule 16:00, 17:00, 19:00. Its last recorded run was scheduled October 14 at 17:00, started 17:07:14 and completed 17:15:41 Taipei. "Completed" describes the agent run, not all datasets succeeding.

The recorded result states TWSE October 14, 1244 records, replicated to Locked; TPEx remained October 8 due to timeout; TWSE T86 October 13; derived market INVALID_MARKET_DATA. It explicitly records a later Source POST receiving Cloudflare 1102, and that the task was paused to avoid repeating the resource-exceeded operation. The recorded result does not identify the deployed Git SHA or prove CPU versus memory as the precise resource cause.

The earliest ancestor available in this repository is 45c49e2f73b40894a94d8be50e762dea4da2270a (October 14). Its already-retained docs/premium-data-update.md records the incident and paused task. Therefore this history cannot establish a last fully working all-market daily-update commit. f04182c037d4c422892b64d8f41c095d7a3dd8ab (v20) and 8f2276a4461745c0848946de0313b253ef77deac (v23) retain update paths; they are code baselines, not proven all-dataset success releases. Source D1 later contains TWSE October 16 and TPEx October 8; neither proves uninterrupted daily automation.

## Original data flow (no user Cloudflare API Token)

Official TWSE MI_INDEX / TPEx dailyQuotes and TWSE T86 / TPEx dailyTrade -> official-daily / institutional-source -> runUpdateStep -> premium-batch-writer (25-row checkpoints) -> existing Sites DB binding -> versioned data_snapshots/data_snapshot_chunks and institutional stores -> heatmap/ranking/history -> frontend. Finance and intraday are separate provider contracts.

The Sites host supplies the DB binding and runtime execution. Public official HTTPS reads do not use a Cloudflare deployment token. A Cloudflare token is needed only to administer/deploy a separately owned Worker/D1 via Cloudflare API. It is not a Taiwan market API key.

Original worker/index.ts has these triggers: signed/owner-private POST /internal/data-update, same-origin POST /api/data-refresh, authenticated Admin POST /api/admin/data-update, selected refresh GET/background calls, and an optional scheduled handler. The real enabled/disabled task was a ChatGPT Automation, not evidence of an installed Cloudflare Cron. One HTTP control operation executes one checkpoint, not the entire market; the original local 10/22 replay requires 101 25-row/checkpoint invocations. Three daily single POSTs cannot by themselves drain that work.

## Exact code changes that preserved the stop

- c66b2a15b708781739f5e35698b9b1e1cc0131c2 (October 20): approved isolated diagnostic build replaced the product Worker, removed runUpdateStep import and update routes, and made scheduled delivery inert; frontend needsRevalidation no longer started a background writer.
- aad9c6f43c834f3357876c3f7edd0a19f3a1bd67: compile-time cloudflare:workers imports redirected to source-reader-runtime. DB writes/batch/exec and background waitUntil are denied. Changing an environment switch alone cannot undo this build capability.
- b59440b restored homepage with a published-only API dispatcher; it did not restore Writers. Current worker/index.ts deliberately still returns a write-disabled response for updater routes.
- 59e4b875dfa91e6a60a7085ecb9c6d61d3c34c8f introduced the default-off remote fixed-publication reader; later activation pins 10/20/root. 5bd1ca581b5911ed4211915396f8bbf6ee809e28 adds default-off latest discovery; it cannot create a missing new publication.

These deliberate protections are not a new finding that the original providers required a Cloudflare token. Reverting them wholesale would also re-expose broad Site transport credentials to legacy write routes and risk duplicate/background updates; it is not an approved fix.

## Changes made in this branch

Repair the existing Sites official-fetch/official-daily path rather than create another cloud stack:
- Exact TWSE MI_INDEX 5xx may use one known same-official-host exchangeReport path within the caller's shared deadline. 401/403/429 and unrelated APIs do not trigger fallback; at most two HTTP calls.
- Official rows are checked for market/date/symbol uniqueness, integer share volume and valid turnover. Disclosed entirely unpriced OHLC rows are excluded explicitly; any malformed priced row rejects the candidate instead of silently disappearing.
- TPEx date-mismatched latest CSV remains rejected; no October 22 file can be relabelled to the old October 12 cursor.

New local integration test reuses original officialDay + beginRowWrite/stepRowWrite + snapshot reader, existing schema and isolated SQLite only. Actual retained October 22 official response publishes 1242 partial records, 25 per batch, 101 checkpoint steps, with exact readback. No Cloudflare Token is used. Corrupt/duplicate rows, 429/auth, unsafe redirects, TPEx date mismatch and production write-denial boundaries are tested. This proves the local original pipeline can run, not production backup, authorization, resource limits or daily completion.

## Minimal sustainable recovery, pending approval

Prefer repairing the existing Source pipeline first: retain existing Source D1, current frontend and Locked HMAC Reader. Do not restore Locked V1 replication or copy its credentials. Locked V2 should continue to read published data from the sole Source and keep its Supabase member/quota service.

1. Establish an actual Source market-data backup/recovery point and verify isolated restore/consistent capture; the separate Cloudflare test D1 backup does not cover Sites D1. This remains unresolved.
2. Prepare a narrowly authorized updater entry/build capability separate from the existing broad Reader transport, preserving exact Reader HMAC, owner-only controls and fail-closed defaults. Do not simply route every legacy API through the app again. No new feature/member UI is needed.
3. Use one approved day and dataset, bounded checkpoints, no monolithic derived/history replay. Verify generation/count/hash, Reader and both sites; measure actual CPU/wall/resource outcome.
4. Resolve TPEx official acquisition and old-cursor versus latest-only CSV incompatibility. Until proven, publish TWSE independently and show the real TPEx gap; do not skip historical holes silently.
5. Reuse the existing Automation only after authorization, backup and write/readback proof. Its job must drain bounded checkpoints with total call/time limits, independent market failure states and actual publication checks. No duplicate task/new Cloudflare Cron, Windows or GitHub deployment machinery is required for this route. A resumed task metadata flag alone is not daily-update acceptance.

Relative comparison: original Source has the smaller integration/configuration change and no new deployment token, but unresolved hosted backup and actual resource/identity checks. Independent Worker has demonstrated independent backup/recovery and immutable publications, but adds Cloudflare deployment credentials, network access, Source integration and a second operational surface. Keep it as a fallback; it is not a prerequisite for repairing the original stack.

No production deployment, D1 write/schema change, Secret setting, Automation update, GitHub Actions dispatch or new resource occurs in this investigation. Original architecture is technically reusable; safe production restoration is conditional, not complete.
