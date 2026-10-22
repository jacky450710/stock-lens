# Protected test release implementation evidence — 2026-10-22

Baseline: `b1250436dca05ed7086abd281513738e876f4f7a`, existing PR #20 branch.
No stock UI, member service, formal Source D1, Site, official schedule or existing
Reader/Admin secret value was changed by this implementation task.

Executed locally on Linux:

- 38/38 focused cases passed: `ci-release`, `ci-accept`, `ci-auth`, `ci-safety`,
  existing `security-scope` and existing `core` tests. The last two were rerun
  because the shared test Worker auth/client gained optional, expiring CI roles.
- Actual AES-GCM encryption/decryption, tamper/wrong-key rejection and multiple
  isolated SQLite restores were performed with synthetic test SQL.
- Release stage integration uses a mock Cloudflare runtime backed by isolated
  SQLite: export -> encrypt -> downloaded-backup gate -> only 0003 -> deployment
  receipt. It proves local gating, not actual Cloudflare export/deploy/PITR success.
- Same-count content changes alter hashes; changed provider bookmark, count errors,
  unknown schema, live leases, corrupt/misbound/expired backups stop before a
  migration. Interrupted, expired fenced checkpoints remain in the backup.
- Approval bootstrap was actually run in a clean temporary directory without npm
  dependencies, with mocked GitHub responses. No real RBAC or sharing changes.
- CI role HMAC, expiry, replay, updater rate limit, Reader/Admin separation and
  existing regular credential compatibility tested using isolated SQLite.
- Service typecheck: pass. Fixed remote test config: pass. Offline bundle: pass.
- All four workflow files parsed as YAML. Script syntax and git diff checks pass.

Logs retained under `/workspace/work/ci-release-final-*` and
`/workspace/work/ci-release-integrated.log`.

Contract references checked from official sources:

- GitHub REST OpenAPI `github/rest-api-description` (main): Environment GET has
  reviewers, prevent_self_review and branch policy but no can_admins_bypass field.
  Workflow approval history provides approved user and Environment ID; that actual
  record is required before cloud operations.
- Wrangler 4.151.2 source: Workers schedules GET result is `{schedules:[...]}`;
  deployments GET result is `{deployments:[...]}`; Time Travel info supports JSON;
  Time Travel restore JSON is the supported noninteractive operation.
- Cloudflare official D1 limits: Free Time Travel seven days / Paid thirty days.
  Recovery workflow deliberately limits backup age to six days. It never assumes
  fourteen-day Artifact retention extends provider recovery retention.

Not executed / not claimed:

- GitHub Environment creation, reviewer policy changes, token setup or paid plan.
- Remote backup/restore, 0003 migration, CI role provisioning, Worker deployment,
  official TWSE/T86 update or new Reader publication.
- Any Sites deployment, membership operation, formal Writer/Cron or traffic switch.
- Remote recovery drill or ten consecutive live automatic trading days.

These require the one-time protected Environment/credential setup documented in
CI-TEST-DEPLOYMENT.md and an approved workflow run. Hosted PR checks are reported
separately by their actual GitHub run; they do not perform remote mutations.
