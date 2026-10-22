# October 22 official source repair

Actual official reads on October 22:
- TWSE `/rwd/zh/afterTrading/MI_INDEX` returned HTTP 503 for 20261022.
- Same official host `/exchangeReport/MI_INDEX` returned HTTP 200, stat OK, exact date 20261022, 1383 raw records. Saved payload SHA-256 is in tests/official/manifest.json.
- Four official STOCK_DAY monthly responses for 8046 returned HTTP 200. October includes October 22; this is direct evidence that official stock data exists and an old site date is not proof of official non-publication.

Engine patch: a 5xx from the primary TWSE path permits one documented official alternate path within the original total deadline. All response identity, date, body, row and publication checks remain. 401/403/429, invalid bodies and unsafe redirects do not trigger alternates. At most two HTTP calls per job fetch attempt; the existing finite persisted retry budget still applies.

TPEx: government catalogue https://data.gov.tw/dataset/11370 retains the current CSV download; https://data.gov.tw/dataset/11371 offers the separate regular-session close file. Only a known same-origin `/errors` 302 from price download permits one request to that distinct public file. No arbitrary redirect, auth/rate-limit workaround, new host or unbounded retry. Record provenance and regular-close session are preserved. This fallback is transport-tested, not remotely proven: no complete current TPEx body was obtained in this environment.

Acceptance: 18 focused tests pass, including official October 19/20/21/22 incremental immutable publication and idempotent Reader replay. October 22 produces 1242 records, partial, root 44d6fa8cde87aa99e59864d48dc98fa2790860bd112ccf44e328e52fa783b18e in isolated SQLite. These are local results, not remote D1/Sites publication. Service typecheck and offline build pass.

Deployment boundary: no Cloudflare credential is configured in this executor and network policy excludes api.cloudflare.com and TPEx. Do not ask the owner to rerun old Windows migrations/backups. Remote test deployment requires a supported credential connection and network grant; production Writer/Cron/Source D1 writes remain unapproved. Existing remote 10/20 publication remains unchanged.
