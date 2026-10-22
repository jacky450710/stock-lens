# PR #20 toolchain repair verification — 2026-10-22

Scope: operational scripts and CI only. No UI, formulas, membership, Sites,
Cloudflare remote operations, migrations or schedule changes.

Executed on this Linux workspace:

- Focused tests: 23 discovered, **22 passed, 0 failed, 1 skipped**. The skipped
  test is native Windows DPAPI; it is included in the Windows Actions matrix.
  Existing empty-export, isolated SQLite restore, full table count scope,
  mismatch/write rejection, stale backup receipts and fail-fast propagation tests
  were rerun because the shared runtime changed.
- New tests: stdout-only and exit-zero semantic JSON errors; numeric redaction;
  real failing Node child; missing/wrong-version/altered-bin toolchain rejection;
  actual direct Wrangler 4.151.2 startup with root 4.92.0 present; CI approval and
  mutation rejection. No token, remote data or owner machine needed.
- Service typecheck: pass, no output/errors.
- Fixed test config check: pass, exact test account/D1, Cron disabled.
- Offline bundle: pass; no Wrangler deploy command invoked.
- Both workflow YAML files parsed successfully; git diff --check passed.

Logs retained in the workspace:
`/workspace/work/pr20-toolchain-tests-final.log`,
`/workspace/work/pr20-toolchain-typecheck.log`,
`/workspace/work/pr20-toolchain-config.log`,
`/workspace/work/pr20-toolchain-build.log`.

Not certified by these results:

- Native Windows 0xC0000409 eliminated: **not yet verified**. The classification
  remains fail-closed with no retry; the original OS crash cause is unknown.
- The owner's stdout437 API error: **unknown**, no original body available.
- Native DPAPI/remote backup after this patch: **not run here**.
- GitHub hosted workflow execution: must be checked separately after push.
- Cloudflare remote deployment or new official trading-day publications: **not run**.
- TWSE/TPEx/T86 daily automatic operation / ten trading days: **not certified**.

Current safe cloud constraints were checked once: managed environment has GitHub
credentials only and no api.cloudflare.com grant; repository has no deployment
Environments. Repository Actions settings API returned HTTP403 (integration scope),
which does not prove Actions is disabled. No permission settings were changed.

No new ZIP or instructions to rerun Windows diagnostics were sent to the owner.
CI backup/deployment custody and approval gates are documented in CI-ROLLOUT.md.

Hosted CI run 39729376444 passed on both Ubuntu and Windows for the initial repair;
Windows executed native DPAPI synthetic-SQL roundtrip and isolated restore.
A final call-site audit also updated the legacy `complete-remote-test.mjs`
continuation to use the pinned resolver and preserve structured nested errors.
Only its affected toolchain suite was rerun locally: 7 cases, 6 pass, 1 native
Windows skip. The final PR CI reruns the matrix for the resulting commit.
No legacy completion, key rotation or remote operation was actually executed.
