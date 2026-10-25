# TPEx official CSV verification — 2026-10-25

Outcome: **Sites HTTP NOT_TESTED; integration/publication BLOCKED.** No application code, Secret, D1, member, HMAC, quota, chart gesture or adjusted-K calculation change.

Current official links confirmed by opening each government dataset resource once:

| Dataset | Current government-linked CSV |
|---|---|
| https://data.gov.tw/dataset/11370 | https://www.tpex.org.tw/web/stock/aftertrading/DAILY_CLOSE_quotes/stk_quote_result.php?l=zh-tw&o=data |
| https://data.gov.tw/dataset/11371 | https://www.tpex.org.tw/web/stock/aftertrading/otc_quotes_no1430/stk_wn1430_result.php?l=zh-tw&o=data&se=EW |

Both dataset pages describe free daily official EOD data under Government Open Data License v1. The first includes a **next-day** reference-price field; it is not a current-day reference. Both describe Change and OHLC/volume/turnover. A published schema/license and current link do not prove downloadable contents, a particular trade date or whole-market coverage.

Both resource links returned403 in the web research tool. This is **NOT a native Sites HTTP measurement**, and does not establish a TPEx-to-Sites403 or why access was denied. No repeated retries or third-party mirrors were used.

| Measurement | 11370 native Sites | 11371 native Sites |
|---|---|---|
| HTTP test | NOT_TESTED | NOT_TESTED |
| HTTP status / Location / Content-Type | UNKNOWN | UNKNOWN |
| Date / parsed valid count / change coverage | UNKNOWN | UNKNOWN |
| 6274 / 6173 / 3105 CSV values | NOT_VERIFIED | NOT_VERIFIED |

Existing `lib/tpex-official-published.ts` retains the 11370 price and separate institutional URLs, manual redirects, 8s request timeout, 2MB body bound, MIME and HTML rejection. The 11371 URL is different and has not been silently activated. `worker/index.ts` does not expose the former internal diagnostic route, and `source-product-reader.ts` has no callable CSV-test resource. Available native Sites tools provide hosting/config/log/storage operations, not arbitrary authenticated runtime HTTP execution. The known executor CONNECT restriction prevents direct private Site execution; no additional failing private request was repeated here.

Without a genuine Sites download payload, no CSV row was adapted, no reference derived, no quote count/percent invented, no heatmap success asserted. Existing PR60/61 official-Change candidate is retained untouched and remains unpublished; its JSON fixtures are not presented as CSV evidence. No third-party provider added and no testing/Build rerun for documentation-only edits.

Sites metadata confirms unchanged Unlocked v58 https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/ and Locked v32 https://stock-lens-deployment-probe.jacky-peggy-6679.chatgpt.site/ . No version saved or deployed this round.

Necessary next condition is a supported, authenticated, bounded native Sites CSV execution path. Only a real successful download can establish schema/date/coverage and permit Adapter integration and publication. STOP; no owner Windows flow, new service, proxy or unlicensed alternative proposed.
