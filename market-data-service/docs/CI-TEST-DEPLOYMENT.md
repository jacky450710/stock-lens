# Protected Cloudflare test release and recovery

This implements the owner's 2026-10-22 CI authorization. It uses only the existing
independent test account/Worker/D1. It does not modify a ChatGPT Site, formal Source
D1, membership database, formal Writer or formal Cron. No Windows procedure is
needed. No resource is created, no paid Cloudflare plan is enabled.

## Actual workflows

- `.github/workflows/market-service-checks.yml`: credential-free Ubuntu/Windows PR
  tests, config, service typecheck and offline bundle.
- `.github/workflows/market-service-cloud-preflight.yml`: separately approved,
  read-only connectivity check; optional, not a required owner diagnostic exercise.
- `.github/workflows/market-service-release.yml`: manual, protected test deployment
  with encrypted durable backup and mandatory downloaded-backup verification.
- `.github/workflows/market-service-recover.yml`: separate manual **destructive test
  recovery**. Never invoked automatically by a failed release.

All cloud workflows share one non-cancelling concurrency group. No `schedule`
trigger, push auto-deploy, retry loop or `continue-on-error` is present. PRs receive
no Cloudflare credential. Workflow actions are pinned by commit SHA. Mutating
programs require the exact repository, feature ref, 40-character commit SHA,
run identity and first attempt; they reject a GitHub “rerun failed jobs” attempt.
A newly reviewed dispatch rechecks the current database and skips completed
migrations rather than replaying 0001/0002. No automatic workflow dispatch occurs.

## Exact allowed resources

| Resource | Required identity |
|---|---|
| Account | `f3daff96c8ef17ca3dc70c3ef051546e` |
| Worker | `stock-lens-market-data-test` |
| Worker origin | `https://stock-lens-market-data-test.jacky450710.workers.dev` |
| D1 | `stock-lens-market-test` |
| Database UUID | `bdcfcca3-b13e-4fd4-95aa-62d370a53565` |
| Binding | `MARKET_DB` |
| Git ref | `refs/heads/feature/market-daily-engine-acceptance` |

Before export, the program reads actual Cloudflare D1 identity, Worker bindings,
schedules and deployment versions. Unknown bindings, a different D1, active Cron,
fixture enablement, schedule flags or progressive/multiple versions stop the run.
There must already be a Worker and the completed 0001/0002 migration ledger.
Bindings named DB on Sites are never queried or used. Existing Reader/Admin/
Updater values are never read, copied or replaced.

## Release gate sequence

1. GitHub repository must remain private. Environment `market-test` must require
   reviewers, prevent self-review and allow exactly this feature branch. Inside
   the protected job, the API must show an approved review by another user for
   the same Environment/run. Missing approval history or an admin-bypassed job
   stops before Cloudflare calls. GitHub's official Environment GET schema does
   **not** expose `can_admins_bypass`: a missing fictional field is not used as
   evidence. Prefer disabling admin bypass in the UI as defense in depth.
2. Install locked tools and run offline gates. Validate AES key and official-data
   check window before collecting data or modifying D1. Wrangler is exact 4.151.2
   through the direct CLI, not root 4.92.0 or npx/PATH resolution.
3. Capture a Time Travel bookmark, export via supported `d1 export`, restore into
   a fresh local SQLite, check schema/indexes/triggers, integrity and foreign keys.
   Verify every allowlisted table count with one bounded SELECT per table, and
   calculate deterministic content hashes and published row/root chains. A live
   lease or nonempty transaction guard stops. Expired, fenced paused checkpoints
   are preserved, not cleared. Require unchanged schema and unchanged provider
   bookmark through all export/count operations; concurrent writes fail closed.
4. AES-256-GCM encrypt SQL **and manifest** with a fresh 96-bit IV and authenticated
   format header. Manifest binds account/D1/Worker, reviewed SHA/run, SQL checksum,
   schema and every table checksum/count, publication dates/roots, migration hash,
   previous Worker version and Time Travel point. No secret values are included.
5. Upload only `backup.slbk` to this private repository's `market-test-backup`
   Artifact, retention **14 days**. This explicitly uses the newly authorized
   encrypted-Artifact option; plaintext SQL/SQLite/manifests are never uploaded.
   Remove the original local cipher, download the uploaded artifact by exact ID,
   check its expected SHA-256, authenticate/decrypt, independently restore again,
   and compare all table/schema/publication fingerprints. The key is not in Git,
   the artifact, CLI arguments or logs. Private scratch is deleted on success or
   failure; the encrypted Artifact remains available if later stages fail.
6. Recheck backup freshness (30 minutes), target/previous Worker and stable bookmark.
   Inspect the actual migration ledger: only missing `0003_dataset_publications.sql`
   may run. Unknown migration files/ledger rows stop. Verify its ledger entry after
   apply. 0001/0002 are not repeated, and Worker startup does not migrate anything.
7. Generate fresh CI-only Reader/Updater credentials inside the runner, mask them,
   pass them to Cloudflare only via stdin, and retain them only in the masked
   runner environment. Only `CI_READER_KEY` / `CI_UPDATER_KEY` are configured;
   existing Reader/Admin/Updater keys are unchanged. Deploy the fixed test Worker
   with fixtures off, all schedule flags off, empty Cron, and `CI_ACCESS_UNTIL`
   at most three hours ahead. These roles have no Admin authority; after expiry
   authentication rejects them before D1 access. They are not given to Sites.
8. Validate anonymous access and CI Reader update attempts are rejected. Prove the
   CI Reader credential first, then run bounded official TWSE price and TWSE T86
   jobs for the same date. Date defaults to the Asia/Taipei candidate, not 10/20;
   an optional input is limited to weekday candidates within 20 calendar days.
   Actual official response dates/shape/gates must validate before publication.
   Run during a weekday **16:00–23:59 Asia/Taipei**. Holidays/unpublished data fail
   safely; the clock is not publication evidence.
9. At most 140 checkpoint calls per dataset, 31 seconds between updater calls,
   170-minute acceptance deadline, no retry of an HTTP failure/cooldown. One
   explicit idempotency repeat must return zero steps. Reader verifies date,
   version, every record checksum and final root. Successful metadata goes into
   the job summary. Both markets remain `partial` where the existing contracts
   specify partial. No TPEx or ten-trading-day success is inferred from this test.

Exports are capped at 32 MB, encrypted payload at 48 MiB and table traversal at
100,000 rows per table. Exceeding a bound blocks release; it does not truncate a
backup. Hosted runners process these bounds; no full export is loaded in a Worker.
The remote snapshot guarantee is the stable provider bookmark around the official
export, not equal counts alone. If supported Time Travel/binding metadata cannot
be verified with the token, the program stops instead of guessing.

## Executable recovery

Use Actions **Explicit independent test D1 recovery**, choosing the same feature
branch. Supply the original release run ID and the exact confirmation
`RESTORE_TEST_D1_FROM_VERIFIED_BACKUP`, then obtain protected Environment approval.
There is no command to paste into PowerShell.

The recovery job downloads the prior encrypted Artifact from this repository,
verifies its release workflow/ref/SHA/run identity, decrypts and independently
restores it locally, and checks all hashes before any remote restore. It only
accepts a backup at most **six days old**. [D1 Free Time Travel is seven days](https://developers.cloudflare.com/d1/platform/limits/); 14-day Artifact retention
must not be mistaken for a 14-day provider restore window. Keep the encryption
key in the owner's password manager as well as Environment Secrets; do not rotate
it away while retained backups depend on it. Lost keys make backups unreadable.

Recovery deliberately stops only the test Worker's entry point (`503`), keeps Cron
empty, waits 35 seconds and checks no live leases remain. This creates a temporary
outage for any consumer of this **test** Reader; no Sites settings are changed.
It then calls supported Time Travel restore on the exact test D1/bookmark,
exports the restored database and matches every schema/table/publication hash
against the encrypted backup. Only after reconciliation does it select the
recorded previous Worker version. If any stage fails, it stops with the test
entrance closed; no automatic repeat, clear-table SQL, or forced rollback is used.
A provider timeout is an uncertain outcome: inspect actual state rather than
blindly replaying restore. A rejected old Worker version/secret compatibility
also stops; never substitute another database or relax the checks.

The offline SQL backup can still be decrypted and restored to isolated SQLite
beyond the Time Travel window. Rebuilding a remote database after that window,
after Artifact expiration, or when the old version is unavailable requires a
separately approved recovery plan. No new D1 is silently created as a fallback.
Code rollback alone never counts as D1 recovery. No recovery has been executed
against Cloudflare by this implementation task.

## One-time owner setup — only remaining human actions

1. Review/accept the workflow changes through the normal repository process;
   manual dispatch needs workflow definitions on the default branch. Do not merge
   other experimental functionality blindly. In repository **Settings → Environments**
   create/configure `market-test`, an existing trusted reviewer other than the
   initiating user, prevent self-review, and selected deployment branch
   `feature/market-daily-engine-acceptance` only. Disable administrator bypass
   if available. If the private-repository plan cannot enforce required reviews,
   stop: do not make the repo public, remove review gates or buy an unapproved plan.
2. In [Cloudflare API Tokens](https://dash.cloudflare.com/profile/api-tokens),
   create one custom token confined to account `f3daff96c8ef17ca3dc70c3ef051546e`
   with **Account → Workers Scripts: Edit** and **Account → D1: Edit**. Use token
   expiry. No Zone, route, DNS, R2, membership, Sites or account-wide administrator
   permissions. Cloudflare may scope these grants to the account rather than one
   Worker/D1: code allowlists add protection, but are not provider resource-level
   IAM. If other sensitive resources share that account and acceptable isolation
   cannot be established, do not broaden the token; stop for an approved boundary.
3. Store only two Environment Secrets in GitHub's secure UI:
   `CLOUDFLARE_TEST_API_TOKEN` and `MARKET_BACKUP_KEY` (a password-manager generated
   **64 hexadecimal characters**, 256 random bits). Keep an owner-controlled
   recovery copy of the encryption key. Never paste either value into chat.
   No existing Reader/Admin key entry or key rotation is required. Check included
   GitHub Actions minutes/storage and disable paid overages; the acceptance job
   can consume up to three runner-hours. No paid quota is assumed or enabled.
4. Run **Protected independent market test release** on the reviewed feature
   branch during the official check window and approve the pending Environment
   job through the authorized reviewer. All backup/migration/deploy/update/readback
   steps then run automatically. This is one controlled dispatch, not a sequence
   of owner diagnostics. A failed stage is not automatically retried.

The optional read-only preflight uses `CLOUDFLARE_TEST_READ_TOKEN` if an owner
separately wants that workflow; it is not required for the release and no such
extra token is requested here.

## Evidence boundary

This PR supplies runnable workflows and local synthetic integration/security
verification. Until the owner-configured protected release actually succeeds,
there is no claim of a remote backup, 0003 apply, new Worker version, new official
trading day, daily Cron, or restored production service. Formal Source/Writer/
Cron and Locked/Unlocked traffic switches still require separate explicit approval.
