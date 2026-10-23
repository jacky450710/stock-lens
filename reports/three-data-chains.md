# Three official data chains — 2026-10-23

| Delivery | Original backend source / product API | Verified gap at v49/v23 | Completion gate |
|---|---|---|---|
| TPEx quotes and history | TPEx OpenAPI quotes; afterTrading/tradingStock monthly JSON; /api/quote, /api/stock | Official Sites quotes redirected to /errors; monthly history has no production success evidence | 6173/6274/3105 same dated official quote, actual historical bars, independent valid analyses in both Sites |
| 60 institutional sessions | TWSE T86 / TPEx dailyTrade; /api/institutional before/dates | Four-day pages can stop at first transient failed date; production 60-session sequence not yet observed | Calendar-derived 60 distinct dates; expected/received/missing and 3/5/10/20/30/60 exact raw-share sums for specified stocks |
| 24 published revenue months | TWSE/TPEx latest official revenue plus MOPS monthly archives; secondary analysis | Old archive hostname returns 404; four-month enrichment lacks a consumed continuation; latest month is not 24-month history | 24 contiguous published months with identity/date/unit evidence; MoM/YoY only with valid comparisons; browser consumes bounded pages |

No D1 migration, member changes, new data service, Writer/Cron enablement or Secret changes. Local tests are not production acceptance. Official rejection, timeout and missing-symbol cases remain explicit; no fabricated rows or full-period totals.

## Implementation evidence (not formal acceptance)

- Production v49 logs: 8996 page 2026-10-05/02/01/09-30 returned three valid rows and a 3500ms timeout for 10/01, then continuation stopped. The client now visits all other expected dates before one bounded cooldown/resume of the missing date.
- Production v49 logs: MOPS archive months 2026-09/08/07/06 on the old hostname returned HTTP404. The official legacy MOPS site hosts the revenue query at https://mopsov.twse.com.tw/mops/web/t21sc04_ifrs; archive HTTP success still requires production confirmation.
- Production v49 TPEx OpenAPI quotes and institutional requests return HTTP302 to official /errors; no redirect or HTML is accepted as data. Monthly per-stock endpoint is an independent official fallback, not an access-control bypass. No production success is assumed.
- New regression cases: six pass for calendar completeness, official comparative amount units, bounded six-page revenue consumption, rejected/mismatched response, 59 successful institutional days despite one timed-out day, and signed read-only wiring.
- Existing relevant Source regressions: 11 pass. Unrelated data-integrity write tests: four failures also reproduced unchanged on v49 baseline because Source write protection is enabled; not counted as passed.
- Both Production Builds pass. Typecheck retains pre-existing missing Workers/D1 declarations and other baseline diagnostics; no new semantic diagnostics (missing-D1 suggestion variants normalized).
- Locked continuation is inside existing /api/stock authentication, HMAC binds anchor and months, canReadStock still runs, and GET never invokes finishAnalysis. Writer/Cron, migrations, Secrets, bindings, members and sharing remain unchanged.

## Outstanding production acceptance

A production 60-day history for 2330/1802/1303/one TPEx stock and 24-month revenue for 2330/1802/1303/6173 have NOT been proven by local tests. Each page logs source HTTP/date/count/units plus public market amounts; inspect those only, never request headers. Runtime access from the executor is restricted; do not turn proxy denial into an official-source diagnosis.

## Hydration regression found and fixed

The common resolver previously spread a late secondary response over the primary state, erasing completed continuation rows. It now preserves a same-stock, same-market, validated, at-least-as-new institutional/revenue continuation when secondary is shorter. It preserves official comparative amounts through revenue resolution. A regression with 60 captured T86 days and 24 revenue calendar months versus late 4-day/1-month hydration passes. Revenue figures in that unit test are synthetic boundary fixtures, not formal financial acceptance.
