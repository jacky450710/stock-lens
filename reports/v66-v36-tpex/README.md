# v66/v36: TPEx production failure evidence and bounded corrections

## Production finding, not a mocked success

Existing Source v65 Worker records at 2026-11-01T04:26:39Z show the same request (`bf61d92781372bf8c72e740a1da4a93a`, GET /api/data-status) receiving302→https://www.tpex.org.tw/errors for all five actual active routes:

| Origin https://www.tpex.org.tw + path | Actual status | Redirect | Error |
|---|---|---|---|
| /openapi/v1/tpex_mainboard_quotes |302|/errors|OFFICIAL_REDIRECT_ERROR_PAGE|
| /openapi/v1/tpex_mainboard_daily_close_quotes |302|/errors|OFFICIAL_REDIRECT_ERROR_PAGE|
| /www/zh-tw/afterTrading/dailyQuotes |302|/errors|OFFICIAL_REDIRECT_ERROR_PAGE|
| /openapi/v1/tpex_3insti_daily_trading |302|/errors|OFFICIAL_REDIRECT_ERROR_PAGE|
| /www/zh-tw/insti/dailyTrade |302|/errors|OFFICIAL_REDIRECT_ERROR_PAGE|

Other preserved requests include GET /api/market-flow with the same failures. TWSE price and institutional publications remain200, date2026-10-30,1249/1079rows respectively. The100-record query cap means this is not a complete audit. It does not preserve6173/6274/8069individual traces, exact query values, response.url, or Content-Type; these are NOT_RECORDED, not inferred. A separate error-only query returned four canceled heatmap requests with1–112ms CPU and1.4–6.9s wall time, not evidence of1102. Do not infer that every user refresh reached the same stage.

The active v65 quote path already uses OpenAPI first and the modern JSON backup third. No legacy PHP request occurs in this captured primary/fallback chain. Modern backup was actually attempted and refused, not skipped by a parser or an empty D1 snapshot.302alone does not prove that PHP was retired or identify WAF/IP/region policy; TPEx must confirm its allowed backend contract.

## Minimal corrections

- Compatible TPEx transport enforces manual redirects even in explicitly selected legacy Header mode; TWSE/non-TPEx request init and Headers remain unchanged. Existing same-origin redirect limits and auth/challenge/error-page rejection remain.
- Fixed quote alternatives may advance on explicit HTML and non-JSON media types as well as the existing error-page redirect. HTML falsely labelled application/json is recognized before market parsing.403retains the original single OpenAPI backup;401/429, timeouts/network failures and valid JSON with invalid financial fields do not gain unbounded retries.
- Latest institutional requests now prefer modern dailyTrade (Daily/EW/empty id/date/JSON), then the fixed existing OpenAPI when the modern route rejects or returns the recognized format error. Dated historical fallback still requires the response's actual date to equal the requested date. No latest-to-historical relabelling.
- TPEx HTTP audit now records sanitized actual request URL, actual response.url when available, status, media type or NOT_PROVIDED, safe Location, and HTTP-only error classification. Native Worker requestId joins audit stages. No Cookie, Authorization, token, body, full owner ID or member data is recorded. HTTP200is explicitly not data verification.
- Regional OTC quote namespace reference-v3→v4; normalized daily cache v2→v3. Institutional verified6-hour progress is intentionally retained; discarding it would cause unnecessary refetches. Both frontends use a new heatmap browser bucket and do not persist a missing-market response or reload the old empty-market bucket.
- Source heatmap already fetches both official markets before retained fallback and merges validated publications. That behavior is retained and regression-tested; no Writer, D1 update or trusted-snapshot replacement is used for refresh. Individual source cooldowns, concurrency and byte/time limits remain in force.
- Official2026calendar exclusions09/25,09/28,10/09,10/26already work in v65. Retained official calendar replay confirms60sessions through10/30start08/04and latest5are10/23,10/27–30. No hard-coded holidays or API errors reclassified as holidays were added.
- Monthly OTC history already uses modern tradingStock. No unverified URL or paid/third-party provider was introduced. Legacy CSV helpers remain available as existing explicitly bounded compatibility code, not the active first-priority path.

## Verification and scope

Existing Source regression228/228; retained v65 recovery8/8; new TPEx format/cache/audit7/7; Locked47/47; signed Source65/66+Locked36cross-version18/18 (two parents included). Both Production Builds PASS. Source TypeScript127existing diagnostics; Locked137existing; zero new. Lint1667errors/194warnings and1298/168respectively, zero new. Commands exit nonzero for those existing global debts; do not call global TS/Lint clean. Comparison uses exact deployed bases and normalized diagnostic locations. Source/Locked market-hub content hashes match. New format/media/status faults are synthetic; retained actual3-stock TPEx values verify parser/Reader behavior, not full-market HTTP success.

No SQL/schema/migration/binding/environment/Secret, Writer, Automation, membership, HMAC, quota, K-line or adjusted-price changes. Locked code change is only the shared heatmap browser-cache lifecycle. D1 metadata/table counts cannot prove a backup or zero pending migrations; Owner's existing deployment authorization is used without fabricating platform evidence.

## Publication and remaining acceptance

Owner authorizes Source v66and Locked v36private publication after checks. Actual commit/version/deployment receipts are recorded separately after publishing. Code rollback targets Source v65/5a4aee8c13b48c6b030d4bd7739a716b3e442fce and Locked v35/f96f0e91626841af394cdf77049e21f07d333c0e.

Confirmed current core blocker is302from all active TPEx official candidates. Changing ordering/cache cannot create refused data. Positive OTC coverage,6173/6274/8069quote/history/institutional usability and phone acceptance remain unverified until true runtime responses exist. Codex has no authenticated browser or supported arbitrary Sites HTTP execution tool; diagnostics stay disabled. Use passive platform logs, not repeated shell/proxy/header experiments, for available post-release evidence. TPEx must clarify permitted backend access if the same refusal persists. No official market recovery is claimed.
