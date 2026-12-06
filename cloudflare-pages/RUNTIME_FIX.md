# Source Pages runtime fix

Only deploy/pages is changed. ChatGPT Sites, NAS SQLite, Cloud Sync and membership backend are unchanged.

Root causes reproduced locally:
1. Vite's generated `.wrangler/deploy/config.json` redirected deployment to a Workers config with empty vars. The later root wrangler.json did not supply the intended Pages runtime settings.
2. The outer Worker fetch bindings and the capability-filtered module env were separate reads. Source now scopes invocation bindings through AsyncLocalStorage; all Readers keep the existing readonly capability proxy and request isolation.
3. Copying Vinext's SSR chunks as Pages modules broke SSR's back-reference to index.js. prepare-pages bundles the complete module graph into one `_worker.js` before upload.

Source retains exact identity, unlocked mode, explicit readonly admission and assets checks. Non-secret admission vars are declared in runtime-config.mjs and fed into the Vite build. All non-GET/HEAD methods and writer/bootstrap routes remain closed even if an updater flag is set. D1 SELECT allowlist/writer denial and signed Reader HMAC checks remain. Missing configuration still denies admission.

Local verification: production build, actual Pages Worker SSR HTTP200, frontend asset200, API mode unlocked, all attempted mutation methods405. Ten Worker/Reader/security fixture tests pass, including empty module env with valid fetch bindings, async request isolation and actual R2 metadata Reader. No live credentials are used in tests.

GitHub Actions Pages Source runtime verification waits for the exact deployed revision and verifies live homepage/assets, API mode, R2 institutional metadata, R2 market snapshot and mutation denial. A build alone is not a live pass. Results are in `pages-source-verification/source-report.json` workflow artifact.

If live health says R2 missing, enter only these Secrets in Cloudflare → Workers & Pages → stock-lens-unlocked-jacky → Settings → Variables and Secrets → Production:
- R2_ACCESS_KEY_ID (existing stock-lens-private Object Read Only key)
- R2_SECRET_ACCESS_KEY (matching secret)
- MARKET_READER_V2_SECRET (matching Locked Reader HMAC, needed before Locked)
Never put values in chat or Git. Mode/admission/disabled-updater variables are non-secret and shipped by code. If old same-name Dashboard secrets conflict with config vars, use the deployment log to identify that specific conflict rather than removing the source admission checks.

Locked Worker/Gate/Gateway/session/quota files are untouched. Source live pass is required before completing Locked Pages configuration and acceptance.

Live Source verification for commit4754841a42544df08c795e2c6f99914881664e6c passed via GitHub Actions run43734364758 and Cloudflare deployment58a389f5-ee4a-46aa-8ca2-8b6111e2cfb2: homepage200, assets200, Source mode, R2 index121 shards, generation20261113T215017865444, market1949 stocks (TWSE1054/TPEx895), mutations405. Source R2/HMAC presence was true; no new Source credential entry is needed.

The follow-up Locked configuration declares only the existing non-secret mode, site identity, Gateway URL and pinned Source Reader URL. Locked's Worker, Gate, session/permission/quota and Gateway implementation remain byte-identical. Required Locked Secrets (Production → Variables and Secrets) remain LOCKED_V2_GATEWAY_SECRET, LOCKED_V2_READER_SECRET (matches Source MARKET_READER_V2_SECRET), LOCKED_V2_READER_DISPATCH_TOKEN. Actual authentication and quota acceptance require a real member session; public readiness is checked separately after Source passes.


Locked live probe on GitHub Actions run43735110650 confirmed ENOTFOUND for stock-lens-locked-jacky.pages.dev; Source passed. A project bootstrap step is now prepared and gated behind the Source job. It does nothing without the repository Actions Secret CLOUDFLARE_PAGES_API_TOKEN (Account: Cloudflare Pages Edit, only account f3daff96c8ef17ca3dc70c3ef051546e). The Owner can set that Secret through GitHub Settings → Secrets and variables → Actions; no value belongs in chat. Once delegated, the engineer can rerun the job to create the project using the Source's existing GitHub connection and Locked root/build settings. This step never copies R2/Gateway/HMAC secret values, changes membership records or modifies the Source project. The three existing Locked Secrets still belong in the new Locked project's Cloudflare Production secrets settings.


The delegated bootstrap created stock-lens-locked-jacky on2026-11-15. Project creation alone did not produce an immediately available deployment/DNS record. The existing bootstrap now lists/polls production deployments and starts the first Git deployment with the documented multipart Pages deployment API when none exists. It reports deployment IDs/status and only Secret-name presence, never values. A fixture verifies Git-branch deployment, three missing-secret reporting and no Source mutation. Public Locked readiness records homepage/mode/anonymous API status separately; missing Gateway configuration stays fail-closed and is never treated as member acceptance.


## Superseding Pages key repair (2026-11-15)
The earlier three-secret instructions above are historical. Pages now requires only LOCKED_V2_GATEWAY_SECRET and LOCKED_V2_READER_SECRET. See KEY_RECOVERY.md for the additive Gateway rotation and the retained HMAC checks. Legacy Sites files and configuration are not changed.
