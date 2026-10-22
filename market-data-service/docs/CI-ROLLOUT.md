# PR #20: stop requiring Windows as the release executor

## Proven facts and uncertainty

The root lockfile selects Wrangler 4.92.0. Previously `node npm-cli.js exec
--package=wrangler@4.151.2 -- wrangler` delegated executable selection to npm/PATH.
Now a separate lockfile installs exactly 4.151.2, verifies package version/bin and
executes the CLI directly with Node, shell disabled. No `.cmd` or project binary
lookup is used. Missing tools get one bounded local npm ci, not repeated retries.
The official Wrangler wrapper itself still spawns a Node child with IPC. There
is no proof that IPC, SQL size or Node caused 0xC0000409: this is classified as a
Windows fail-fast exit, not an invented Cloudflare error or empty-database result.

The owner's 437-byte stdout was not supplied; the underlying API error remains
unknown. The reporter now handles stdout-only JSON errors, even with exit zero,
and emits only numeric API codes/status and safe process metadata. No error text,
signed export URL, credential or backup content is emitted. Parent runners retain
the safe diagnosis. Counts remain one short SELECT per allowlisted table, with
no skipped/mismatched table or automatic retry. DPAPI has bounded timeouts.
Export, restore, schema, all counts, hash and DPAPI readback must pass before the
success receipt is written. Failed backups cannot authorize migrations. Prior
`.local` files and successful migrations are retained.

## Automation delivered

`market-service-checks.yml`: credential-free Linux/Windows PR checks, Node 24.19.0,
SHA-pinned actions, isolated Wrangler lockfile, focused process/count/backup/CI
safety tests, typecheck, config and offline bundle. Windows DPAPI testing uses
synthetic SQL and isolated SQLite only. Linux results do not certify Windows.
No Cloudflare/Reader/Admin credentials are available to PR checks.

`market-service-cloud-preflight.yml`: separate manual workflow, exact repository
and reviewed feature ref, protected `market-test` Environment required before any
credential is requested. Required reviewers, no self-review, no administrator
bypass. Inaccessible/missing protection fails closed; GitHub then enforces approval.
The cloud step uses environment Secret `CLOUDFLARE_TEST_READ_TOKEN`, the exact test
account/database and a single schema-count SELECT. No deploy, migration, restore,
secret mutation or Cron; no backup upload to GitHub logs/artifacts. An offline
check never sets deploymentReady=true. No existing Worker is disabled by this PR.

## Consolidated owner authorization (no Windows diagnostic instructions)

Configure protected GitHub Environment `market-test`, a reviewer other than the
initiator, self-review prohibited, administrator bypass disabled and branch limited
to `feature/market-daily-engine-acceptance`. Store a Cloudflare custom token securely
as `CLOUDFLARE_TEST_READ_TOKEN`, with D1 read permission on account
`f3daff96c8ef17ca3dc70c3ef051546e`. Never paste it in chat. If the GitHub plan cannot
enforce required reviewers for this private repo, do not substitute an unprotected
Environment. Keep the workflow blocked pending a supported approval mechanism.
Manual dispatch requires the workflow on the default branch through normal review;
this task neither merges a PR nor changes repository permissions. No OAuth, D1
identity query, ZIP installation, backup or migration rerun is requested.

## Mutation workflow: required gates, not yet activated

Use a separate deployment token, Workers Scripts edit and D1 edit, limited to the
test account. Account-level Cloudflare permissions may cover other resources;
code allowlists do not imply provider-enforced database/Worker scope. Prefer a
separate test-only account if fine-grained provider scoping is unavailable.
Reader, updater and deploy credentials remain separate; no Sites/member tokens.

Before automatic test deployments, approve durable private encrypted backup custody.
Windows CurrentUser DPAPI files cannot be assumed decryptable on hosted runners.
A runner's ephemeral disk and a Time Travel bookmark are not durable verified
restore evidence. GitHub backup uploads remain prohibited. No new bucket, paid
resource or backup destination is created by this change.

Required release order:
1. Reviewed SHA and exact account/Worker/D1/environment; protected owner approval.
2. Quiesce only test jobs; fresh export; isolated schema/index/trigger/integrity/FK/
   count verification; encryption; private durable upload/download; authenticated
   decryption and second isolated restore/hash verification. Stop on any mismatch.
3. Separately authorize pending additive migrations, recording migration hashes.
   Never repeat completed 0001/0002 because a later operation failed. Pending 0003
   remains unexecuted until a valid backup and approved migration step succeed.
4. Deploy fixed test Worker preserving existing secret values and Cron disabled;
   record actual new and prior versions. Never rotate keys on each code update.
5. Bounded official jobs and full Reader date/count/root verification. Persist
   non-secret stage receipts keyed by SHA/account/D1/migration hash. Resume only
   the failed stage with valid dependencies; refresh an expired backup before a
   new mutation, not the whole login/key/migration sequence.
6. Failure stops new jobs and preserves immutable publications. Code rollback is
   not D1 restore. Restore requires an explicitly selected target and isolated
   verification; never automatically overwrite a live published database.
7. Formal Writer/Cron, Source routing and Sites changes need separate approval.

This PR does not enable that mutation workflow without those gates. It preserves
the existing daily TWSE/TPEx/T86 engine, history and publication work. Retained
10/20–10/21 local evidence is not new remote data or ten automatic trading days.
No market formulas, UI, membership data, Sites or formal schedules are changed.
