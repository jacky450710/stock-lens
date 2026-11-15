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
