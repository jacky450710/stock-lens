# Daily gap repair / OTC access contract — 2026-10-24

## Code defects addressed

- `daily-gaps.ts` no longer requires an optional previous-close presentation chain through every later bar. Formation uses two officially adjacent sessions and a verified raw reference (or a common verified adjusted revision). Fill tracking independently validates each later OHLC basis and calendar adjacency. Official monthly OHLC + dated provider change can prove continuity without optional previousSource fields. Unknown tracking, an action, a change mismatch or missing session retains formation diagnostics, but cannot produce a current support/resistance claim. A gap already filled before a later action stays filled.
- Independent monthly reference lookups settle independently: an unrelated earlier-month failure cannot erase usable current-month evidence. Exact OHLCV matching is mandatory before attaching any proof. No history writes.
- Stock resolution preserves verified gap metadata from identical-OHLC rows when a stale history hydration wins the raw series selection. No prices are replaced; incompatible rows cannot donate proof.
- Chart and decision observation use the same price calendar. SVG rectangles use the current viewport, price-pane clipping, fluid width (overriding legacy mobile min-width 720px), non-scaling edges and no pointer interception. Nearest verified open support/resistance contributes to the price range. No rectangle is fabricated where no verified gap exists.

## Evidence and limits

Captured official TWSE 2330 October monthly data: 2026-10-15 down gap, 2450–2490, unfilled through 2026-10-22; resistance relative to 2385. A fresh direct TWSE HTTP query in this executor also returned HTTP 200 / stat OK / 15 dated rows through 2026-10-22. This validates the official sample endpoint, not a private Sites browser session. React emits the real SVG rectangle. Geometry contracts cover 300/340/390/430 CSS widths and panning. This is NOT production phone/browser acceptance; this executor has no supported Sites `cua_repl.js`/browser tool and cannot access the private Site over its CONNECT proxy. No screenshot is fabricated. Latest official candles after the captured period may change fill status and must be checked by the live model.

## OTC source and licensing evidence

No additional OTC parser/provider route is added. Prior actual Sites evidence remains: TPEx full-market primary and alternate, stock-month history and institutional requests redirect HTTP 302 to `/errors`; Fugle Snapshot OTC returns 403, one 6173 quote returns 200 dated 2026-10-22, historical candles return 200 but insufficient validated bars. A one-stock result is not full-market permission.

Official documents checked:

- https://data.gov.tw/dataset/11371 : daily full listed OTC-securities EOD dataset, free Government Open Data License v1, official TPEx CSV download and OpenAPI links. The licensed dataset exists, but neither the browser fetch nor the deployed Sites evidence proves an accessible successful batch from this environment. Open data licensing does not establish network access or explain the `/errors` redirect. Do not infer a precise WAF/IP-block root cause.
- https://developer.fugle.tw/docs/data/http-api/snapshot/quotes/ : Snapshot Quotes is Developer/Advanced-only, supports OTC and COMMONSTOCK.
- https://developer.fugle.tw/docs/pricing/ : Developer NT$1,499/month, Advanced NT$2,999/month; these are personal plans. We cannot inspect the actual subscriber plan from current tools or identify the exact account reason for 403.
- https://developer.fugle.tw/docs/data/intro/ and /docs/key/ : exchange information-use terms and restrictions on transfer/redistribution apply. Paying for a personal API plan does not prove Stock Lens website display/redistribution permission. Necessary Fugle clearance is Snapshot OTC entitlement plus written permission covering this website's display/users, data scope, retention and historical access. No subscription is purchased, no display flag or Secret changed. Contact listed by Fugle: tech.support@fugle.tw.
- https://eshop.tpex.org.tw/zh/product/detail/2c92e01394fcf4c7019518bbf65f000a : official supported subscriber EOD download API route exists; this API-description page alone is not a free subscription to all data. Existing account/contract, exact data products, automated Sites access and external display terms require TPEx confirmation (tpexinfo@tpex.org.tw). No unapproved account or paid product created.

Full-market fresh verified OTC publication: none established. Catalogue's 890 candidates are not a current official active universe. Valid quote/change/previous-close counts and function success rates cannot be calculated without a successful licensed publication. OTC institutional data still needs its separate official source. The unresolved external condition is a permitted, accessible full OTC price/history feed (plus independent institutional access); source access and phone acceptance remain separate blockers.

All Writer/Cron, D1, Secret, membership, quota and HMAC boundaries stay unchanged.

## Verification in this change

Source 25/25 relevant tests and Locked 17/17 tests passed. Both production builds passed. TypeScript has existing project diagnostics (Source 140 / Locked 137); comparison to the prior baseline found zero new diagnostics. No full clean typecheck is claimed. Phone/browser acceptance remains unverified.
