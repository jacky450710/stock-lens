# ETF holdings repair checkpoint — 2026-09-23

## Baseline and scope
Local baseline e0431673fe8311cc985dba873700032a080ad97b, production Core V45.
Only ETF source mapping/parser/API and targeted tests changed. No UI, institutional, Heatmap, Kline or Trial edits.
NOT PUBLISHED: 0056/00878 complete holdings and 0050 previous full holdings are not verified. This is a partial checkpoint, not completed acceptance.

## Source matrix
| ETF | Basic source / type | Complete holdings | Previous / changes | Format / parser |
| --- | --- | --- | --- | --- |
| 0050 | https://www.yuantaetfs.com/product/detail/0050/ratio ; passive | https://www.jojoradar.com/0050 ; captured 50 stock holdings dated 2026-09-23 | Previous full unavailable. https://www.jojoradar.com/0050/constituents?date=2026-09-22 ignores requested date and returns 2026-09-23. https://www.jojoradar.com/0050/diff contains partial weight changes, not previous complete holdings. | HTML data attributes; local captured-source parser PASS |
| 0056 | https://www.yuantaetfs.com/product/detail/0056/ratio ; passive | Official fund page HTTP 200, Nuxt serialized fund metadata. Complete holdings response not verified. No guessed JoJo path is configured. | Unavailable | Official metadata inspected; holdings adapter BLOCKED / not implemented |
| 00878 | https://www.cathaysite.com.tw/ETF/detail/ECN ; passive | Official fund page HTTP 200. Observed issuer API https://cwapi.cathaysite.com.tw/api/ETF/GetETFDetailStockList requires correct API fund identifier, not yet resolved. | Unavailable | GET fundCode=ECN: HTTP 200, body {"result":null,"returnCode":"4005","success":false,"returnMessage":"查無資料"}. Does NOT establish that issuer lacks holdings. |
| 00981A | https://www.ezmoney.com.tw/ETF/Fund/Info?fundCode=49YTW ; active | https://www.jojoradar.com/00981A ; captured 50 stock holdings dated 2026-09-23, distinct from partial changes and derivative table | Previous complete unavailable; share changes only are separately exposed | HTML data attributes; local captured-source parser PASS |

## Root cause and repair
Old parser flattened page HTML and required a signed comma-formatted delta. It omitted unchanged/small-share-change rows and could not reliably align columns. Parser now reads explicit row attributes, verifies source-declared count/date, validates numeric fields, deduplicates responsive copies, rejects conflicting duplicates and incomplete lists.
Canonical records include ETF/stock symbols, name, weight, shares, disclosureDate, source, fetchedAt. Share changes are separate from full holdings. Unsupported mappings return DATA_UNAVAILABLE without requesting guessed 404 routes. No partial list can be labelled complete. Request/parser errors remain REQUEST_FAILED, logged server-side.
Two-full-snapshot weight comparison helper rejects same-date or incomplete inputs and handles exits/entries. Real 0050 prior full snapshot remains unavailable, so API explicitly returns previousHoldings=null, weightChanges=null; synthetic arithmetic unit test PASS is NOT live change-data acceptance.

## Verification
node --test tests/etf-holdings.test.mjs: 5/5 PASS.
Fixture HTML contains only captured source count/date and actual stock row attributes, not invented holdings.
Build: npm run build, exactly once, PASS.
Deploy: zero. Published API validation: UNVERIFIED (no release).
0050 complete current: local PASS; previous full / live changes: FAIL (unverified source).
00981A complete current: local PASS (50, not 9).
0056/00878 complete holdings: FAIL / blocked pending correct verified data response.
Basic metadata: source mapping verified; full canonical basic-data ingestion not completed.
No claim of overall PASS.

## Next bounded steps
Resolve issuer's actual holdings response and API fund identifier; do not add another provider. Verify 0050 previous full snapshot with its disclosure date before exposing calculated weight changes. Reuse the existing source map/normalizer, do not redo the parser. Do not publish as complete until these blockers pass.

## Existing sites
Unlocked: https://stock-lens-unlocked-jacky.jacky450710.chatgpt.site — V45, NOT PUBLISHED this turn.
Trial: https://stock-lens-trial-jacky.jacky450710.chatgpt.site — V13 wrapper / shared Core V45, NOT PUBLISHED this turn.
GitHub checkpoint branch contains only these repaired files/fixtures/report on the earlier report checkpoint; it is not a full production-source mirror. Main was not overwritten. Existing untracked tsconfig.tsbuildinfo excluded.
