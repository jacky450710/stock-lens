# CI rollout status

The owner has now authorized building the protected test deployment pipeline,
including **encrypted-only GitHub Artifacts**. The prior read-only preparation
remains available; it is no longer the whole release design.

See [CI-TEST-DEPLOYMENT.md](CI-TEST-DEPLOYMENT.md) for the implemented release and
separate destructive test recovery workflows, precise target/permission guards,
backup custody and retention, owner setup, stop conditions and evidence limits.

The direct, separately pinned Wrangler 4.151.2 launcher and Windows diagnostics
repair remain unchanged. Existing `.local` files, successful 0001/0002 migrations,
Sites, member data and Reader/Admin secrets are preserved. Do not rerun the legacy
Windows sequence, download a ZIP, repeat OAuth or rotate old role keys for this
CI rollout. The runner generates short-lived test-only verification roles.

The Environment gate now follows GitHub's actual REST schema: Environment GET
has no `can_admins_bypass` field. Required reviewers, prevented self-review, exact
branch policy and a concrete independent approval from the same workflow run
are checked instead. Missing/inaccessible evidence fails closed.

No cloud deployment, remote migration, Time Travel restore, new trading-day
publication, or formal Writer/Cron activation is implied by the workflow files.
