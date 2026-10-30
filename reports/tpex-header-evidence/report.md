# TPEx 403/302 header experiment: evidence and limits

Overall SITES_RUNTIME_NOT_TESTED. Production actions BLOCKED_PRODUCTION_SAFETY. No official calls or production mutations this round. No Provider fix was activated or proposed as verified.

Base149a7afbc316ef70ec395d28454e52d8d0ad6b9b (#69 includes #66 and fixed#62 ancestry). New branch diag/tpex-header-evidence; existing PRs not modified.

## Existing request inventory

All official-online requests execute in the Sites backend. Source produces data; Locked consumes existing HMAC Reader. No frontend direct TPEx request was introduced.

- OpenAPI primary: https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes
- OpenAPI existing fallback: https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes
- 11370 existing diagnostic URL: https://www.tpex.org.tw/web/stock/aftertrading/DAILY_CLOSE_quotes/stk_quote_result.php?l=zh-tw&o=data
- 11371 existing diagnostic URL: https://www.tpex.org.tw/web/stock/aftertrading/otc_quotes_no1430/stk_wn1430_result.php?l=zh-tw&o=data&se=EW
- MIS existing diagnostic-only fixed sample: https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=tse_2330.tw%7Cotc_6173.tw%7Cotc_6274.tw%7Cotc_3105.tw&json=1&delay=0

These are copied from code, not invented. TPEx official OpenAPI documentation index https://www.tpex.org.tw/openapi/ confirms daily-close path. Current government11370/11371 resource mapping is NOT_VERIFIED: do not advertise these legacy diagnostic URLs as freshly verified latest downloads. MIS is not a TPEx domain and its usage/display authorization remains unconfirmed. Not enabled, no MIS experiment scheduled.

`official-online-market::json` sets UA StockLensV2/2.0 and Accept application/json, timeout4500ms, manual redirect,2MB ordinary JSON body limit; OTC large arrays use existing bounded parser. CSV diagnostics use UA StockLens-Readonly-Diagnostic/1.0, Accept text/csv,text/plain;q=0.9,5000ms/1.5MB. Caller header differences preserved in A. Browser B changes UA+Accept+language; C changes onlyUA. This prevents falsely attributing a B-only improvement to UA.

`official-fetch` does not retry TPEx5xx; its single5xx alternate applies only to TWSE MI_INDEX. It permits one same-origin official non-error redirect, rejecting errors/login/challenge/cross-host paths. `/errors` is never followed as a successful data response. Existing primary TPEx /errors result can attempt one existing fixed official fallback. Publication-level error cooldown60s and successful TTL120s remain. No new retry behavior.

## Actual HTTP comparison

| Target | A existing | B browser headers | C UA only | Valid data |
|---|---|---|---|---|
|11370|SITES_RUNTIME_NOT_TESTED|SITES_RUNTIME_NOT_TESTED|SITES_RUNTIME_NOT_TESTED|unknown|
|11371|SITES_RUNTIME_NOT_TESTED|SITES_RUNTIME_NOT_TESTED|SITES_RUNTIME_NOT_TESTED|unknown|
|MIS|SITES_RUNTIME_NOT_TESTED|SITES_RUNTIME_NOT_TESTED|SITES_RUNTIME_NOT_TESTED|unknown; usage rights unconfirmed|
|OpenAPI primary and close fallback|SITES_RUNTIME_NOT_TESTED|SITES_RUNTIME_NOT_TESTED|SITES_RUNTIME_NOT_TESTED|unknown|

All attempts0. No HTTP status/Location/Content-Type/date/stock count invented. 6173/6274/3105 actual quotes are UNKNOWN. Complete machine matrix in http-matrix.json.

Current managed network policy is enforced and excludes www.tpex.org.tw and mis.twse.com.tw. Changing a header in an HTTPS request cannot fix a CONNECT policy denial that occurs before that header can reach the upstream. No proxy bypass, alternative host, borrowed credential, browser impersonation experiment, high-frequency retry or network policy change attempted.

Available Sites native tools provide metadata/log/storage inspection, not an arbitrary HTTP invocation into the deployed Worker. No available supported invocation for the disabled owner diagnostic; no new route, deploy, settings change or re-enabling allowed. Therefore actual Sites UA assignment, header stripping/overrides and accepted outbound header bytes are UNKNOWN. Constructing a Request object alone would not establish transmission or acceptance. A search-service document retrieval is not Sites or Codex HTTP evidence.

Historical evidence must stay separate: saved v61 native diagnostic11370 requesta564ffb6-a840-49ea-bd6f-00890a787597 at2026-10-25T17:23:49.927Z returned302/errors,25ms,0bytes,nullContent-Type,redirect not followed. Older Codex CONNECT403 happened before TPEx; not an upstream403. Existing production10/27 logs also record TPEx /errors302, but contain no browser-UA A/B result. No new claim that either persists unchanged today. 404/429/5xx/HTML cases in this round exist only as synthetic classification tests.

## Changes

Only offline plan/classifier scripts/tpex-header-experiment.mjs, synthetic tests/tpex-header-experiment.test.mjs and reports. It has no fetch implementation, network runner, credentials, Worker imports or published route. Fixed targets only, one attempt upper bound per future plan,manual redirect,5s/1.5MB. MIS excluded from executable plans. JSON200 deliberately returns PARTIAL_DATA until full official schema/date/identity/OHLCV/reference validation is independently completed. CSV content is not incorrectly accepted as JSON. Exact non200 reason retained,302 is not conflated with307.

This is preparation and honest evidence capture, not an executable Sites experiment or market source repair. Since no same-source A/B/C live evidence exists, production Provider headers remain byte-identical. TWSE,TPEx,charts,adjusted data,Writer,bindings,membership,HMAC and quotas remain byte-identical to#69; preservation.json records representative hashes. No official data or prices fabricated.

## Commands and observed results

- `node --test tests/tpex-header-experiment.test.mjs tests/official-online-market.test.mjs tests/twse-crossday-reference.test.mjs tests/tpex-round1-recovery.test.mjs tests/otc-change-reference.test.mjs`:47PASS/0FAIL. Existing retained official payload replay plus synthetic HTTP/header cases; not runtime fetches.
- `STOCK_LENS_LOCKED_CHECKOUT=/workspace/work/locked-adjusted-chart-evidence node --test tests/market-source-locked-integration.test.mjs tests/tpex-header-experiment.test.mjs`:20PASS/0FAIL (16 repeat header tests plus4 Source/actual-Locked cases). No claim of67 unique tests. Reader auth/member contracts unchanged.
- `./node_modules/.bin/tsc --noEmit --pretty false`:exit2,127diagnostics, NOT PASS. Includes unchanged cloudflare:workers/D1Database ambient declarations and existing application typing errors. No TS/TSX production source changed; do not claim global typecheck clean.
- `npm run lint`:exit1,1674errors/197warnings, NOT PASS. Existing repo-wide issues left unchanged; no broad cleanup.
- `./node_modules/.bin/eslint scripts/tpex-header-experiment.mjs tests/tpex-header-experiment.test.mjs`:exit0, no output.
- `npm run build`:exit0, Production Build complete. Build is not upstream acceptance.
- `git diff --check`:PASS.

Raw local logs and SHA256 receipts preserved via validation-log-manifest.json. No tests require actual provider network, members or secret values.

## Final decision

1. UA solved403? Not demonstrated. Known CONNECT403 is a pre-header execution-environment policy issue.
2. 302/errors improved? No evidence; no current A/B/C request executed.
3. Sites fetched valid full OTC quotes? SITES_RUNTIME_NOT_TESTED.
4. TWSE unchanged? Runtime code identical; retained TWSE/crossday regression passes. Today's live site not revalidated.
5. Integrate browser headers into both sites? No: condition not met. Keep current Provider and all protections unchanged. Request-shaping compatibility cannot be used to evade an explicit upstream access refusal.

The remaining step is a supported authorized Sites Runtime readonly execution capability within separately approved production constraints, plus valid target/use contract. This round does not request enabling one, deploying diagnostic code, or asking the owner to repeat browser experiments. Formal D1 recovery/migration safety remains blocked exactly as before. STOP.
