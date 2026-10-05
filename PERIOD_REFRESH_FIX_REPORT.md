# Period API and post-close quote publication

Base: `fa28505b7ad056f17d0d164b205365b4efbe8c2e`.
Scope: two reported data flows only. No Deploy / Publish, Site, database binding, secret or schedule changes.

## A. Bubble positions did not change

The baseline period buttons updated local state only; no request carried a period and `/api/market-flow` ignored period parameters. More critically, a forced summary refresh retained `historyTargetReached=true` and valid calendar counts but returned `sectorFrames=[]` / a latest single replay day. `loadHistory` skipped reads based only on that flag; the older star-map generation was rejected by `sameMarketGeneration`. Thus all four enabled periods aggregated the same single-day input. Memo dependencies already included period; changing the state alone could not restore missing input. Per-period axis normalization could also hide proportional differences.

The component now requests `/api/market-flow?cached=1&mode=history&period=N&investor=total&date=YYYY-MM-DD`. The API reads actual validated D1 sessions and calendars, caches the shared dataset by summary revision and calendar generations, then calculates the requested current and prior windows. Period switching does not call any official upstream API or rebuild the full pipeline. Missing data is declared pending rather than filled from a single snapshot.

The response exposes `period`, `investor`, `date`, `windows`, `availability`, `historyTradingDates`, raw `strength`/`acceleration`, stock `points[].x/y` and sector `sectors[].x/y`. The same stock has different coordinates when its actual period inputs differ. X/Y use a shared reference across 1/5/10/20 so proportional financial changes are not normalized back onto identical coordinates. Raw values remain unchanged.

MarketHub passes the real period request callback to FundFlowMap. Effects include period, investor, timeline date and source inputs; late responses from an earlier selection are discarded. Rendering uses the returned period aggregation. Existing touch, layout, transitions and reduced-motion behavior remain. The history early-return condition now also requires actual frames.

## B. After-close force refresh did not advance today

Actual official query at roughly 14:26 Asia/Taipei on 2026-10-05: MI_INDEX returned `stat=OK,date=20261005`; T86 returned `很抱歉，沒有符合條件的資料!` without a date or rows. At roughly 14:48, the built production Worker integration repeated actual official requests with the same publication state. This is incomplete institutional publication, not an 18:00 date gate or timezone bug.

The old complete-session contract required quotes plus institutional data before publishing any market-facing snapshot. It therefore fell back to 2026-10-02 despite today's valid prices. In addition, the Worker launched background history work for the very same `refresh=1` request, allowing it to compete for the canonical refresh lease.

Quotes now publish as soon as their independently fetched official report validates, to separate TWSE/TPEx D1 pointers. A quote pointer cannot move backwards and different market dates are never merged. The existing complete institutional/flow session remains strict; it does not borrow yesterday's institutional data for today's prices. Heatmap reads the latest quote revision, including cached reads, so today's quotes are visible before institutional publication. Existing financial analysis retains its actual prior complete date.

The force response includes `refreshStatus` (`MARKET_READY`, `QUOTES_READY`, `RETAINED`, `FAILED`) and per-market/per-dataset `datasetStatus`, quote date/revision/coverage and complete institutional snapshot date if available. Quotes-only cold start returns `QUOTES_READY` without fabricating financial rows. A confirmed official empty institutional report says `WAITING_PUBLICATION`; network failure says `FETCH_FAILED`, and mismatch/incomplete responses stay explicit. The UI displays the separate actual quote and institutional dates/status.

The forced request no longer launches a competing backfill job. Existing shared D1 dedup/owner-safe lease still releases in `finally`; a busy request returns `REFRESH_LOCKED` with dataset status and the valid existing snapshot. Successful manual updates make history maintenance eligible again. Fallback past dates reuse previously validated sessions while the newest candidate is still fetched on force.

All candidate and publication checks remain Asia/Taipei. Before 13:30 or on weekends, today's quotes cannot be published as final. No fixed evening gate was introduced and no system date is used as an official data date.

## Validation

- New `tests/period-refresh.test.mjs`: **9/9 pass**.
- Related regression tests (the two flows, official date validation, post-close policy and real D1 lock): **44/44 pass**. No whole-project scan or unrelated large test suite.
- Production build: **pass**. Existing nonblocking vinext route-classification notice remains.
- Actual MarketHub in Chromium 390×844 + built Worker + real local D1: **pass**. Reproduces ready calendar / zero summary frames / older star generation, clicks real today/5/10/20 buttons, records different request params and different rendered left/top coordinates. Period switching performs zero official requests. Financial source reports in this browser scenario are explicitly deterministic fixtures.
- Built Worker + real local D1 with publication-delay fixtures: **pass**. Today prices precede institutional publication, full TWSE then updates independently with TPEx failure, latest D1 readback is immediate, and normal / exceptional / busy lease behavior is checked.
- Actual official TWSE network integration at about 14:48: **pass**. Heatmap has **1,087** valid stocks dated **2026-10-05**; the complete institutional flow remains **2026-10-02**, with `WAITING_PUBLICATION`. Quote D1 readback is 2026-10-05 and the force lease is released. This verifies the runtime code locally with real official reports; it is not a hosted-Site deployment test.

Structured results: `sites-source/reports/period-refresh-verification.json`.

## Files / persistence

Code changes: `app/api/market-flow/route.ts`, `app/api/market-heatmap/route.ts`, `components/stock/market-hub.tsx`, `components/stock/fund-flow-map.tsx`, `lib/market-period-view.ts`, `lib/market-quote-snapshot.ts`, `lib/fund-flow-period.ts`, `lib/post-close-refresh.ts`, `lib/post-close-policy.ts`, `worker/index.ts`. Tests and two focused integration scripts accompany them. One existing failure regression now permits diagnostic dataset metadata while still forbidding fake official daily/quote writes on source failure.

Save a source commit on private `jacky450710/stock-lens`, branch `fixes/stock-lens-market-pipeline`, plus a clean base-to-new patch and full exact-commit ZIP with version manifest. Exclude actual secrets, Git, node_modules and caches/generated build output; scan all exported contents and reopen the ZIP before upload.

Remaining: validate the two flows on the deployed Sites runtime after an authorized deployment, and confirm its TPEx/proxy bindings. This Codex environment cannot access TPEx directly; its failure does not suppress validated TWSE quotes or complete TWSE flow. No credentials were guessed, shared or modified. This source commit is **not deployed**.
