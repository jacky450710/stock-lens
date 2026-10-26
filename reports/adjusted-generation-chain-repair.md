# Listed adjusted history generation and visible-period audit

Status: PARTIAL candidate; no deployment and no generation/write operation.

## Exact baselines / scope

Source v61 b48b9386bd27cf593d4e4fee3a0a495f71083cdd and Locked v32 2533646d0405679c83b349ed109b6289c01b2be8. This branch starts at those deployed versions, not the unrelated OTC reference candidates. No TPEx/provider, member, HMAC, quota, Secret, D1 permission, mobile pointer handling or chart UI change.

## Generation chain, not merely the selector

1. `lib/v2-data.ts:actionsFor` reads FinMind TaiwanStockDividendResult and TaiwanStockCapitalReductionReferencePrice; Yahoo Finance corporate events provide dividends/splits and the required complete timestamp coverage test. These existing source labels do not independently establish full current licensing or official event completeness.
2. `actionFromReference` requires finite before/after reference prices and dates. `corporateSeries` sorts raw days and groups same-day actions; a composite ex_rights_dividend event takes precedence over duplicate same-day dividend events. `timeframes.adjustDailyBars` multiplies only earlier OHLC by the product of event factors; volume remains unchanged. No price gap is treated as an event.
3. `persistPrices` SHA256-hashes the exact action array into corporate_action_revision, validates raw/adjusted OHLCV, then upserts adjusted_price_history in40-row batches. `refreshAdjusted` subsequently saves corporate-actions and v2:detail snapshots. This is a legacy write path, not a newly approved repair job; it has no current safe execution evidence for a formal backfill.
4. `persistedHistory(build=true)` can call that generator in the legacy Next handler. Actual Source Worker intercepts /api/stock and calls source-product-reader -> publishedMarketResource first. The history resource reads published adjusted rows via detailSnapshot; it does not invoke legacy build merely because adjusted=1 is present.
5. Current controlled Source updater datasets are price:TWSE,price:TPEx,institutional:TWSE,institutional:TPEx. Its scoped table allowlist excludes adjusted_price_history. Thus enabling the ordinary market Writer would not constitute an authorized adjusted backfill. No new route or capability has been added.
6. detailSnapshot -> adjustedWindow -> Source history -> assertReaderHistory -> signed Reader -> resolver -> stockChartView all use the retained-period contract. Raw fallback is not an adjusted series.

## Native storage evidence, with timestamps and limits

The saved complete2026-10-25 native D1 inventory covered2115 rows/8 symbols with no truncated pages. It established2330=0 and1303=265; these are that complete inventory's stored counts, not fresh API accepted counts. This round did not repeat85 table-page calls or claim a new full inventory.

1303 saved rows:2025-09-08 through2026-10-13; factors0.9951951951951952 and1; revision8af024f143810449fda1f56e1e36b2c55b1e9ae5370184701378a616812ead4e. A complete single-chunk corporate-actions:1303 record was read directly from native Source D1 this round. It records2026-07-08 before166.5/after165.7, factor0.9951951951951952, two source records (FinMind ex_rights_dividend, Yahoo cash dividend0.8), coverage2025-09-08 through2026-10-13. SHA256(JSON.stringify(actions)) exactly matches every saved1303 row's revision. This verifies stored event-to-version binding, not independent official completeness or permission for a new provider call. No coefficient is invented or written.

2330 has no adjusted rows/revision in the complete saved inventory and no corporate-actions snapshot in the recently read full441-row snapshot index. Absence of an event record does NOT mean no corporate actions occurred. The missing input is complete verified events over the actual raw history period, plus a supported, authorized adjusted generation job. Exact missing event dates cannot honestly be enumerated from absent coverage. The newest full raw D1 count/date and running Source API result are NOT_OBSERVED.

## Real-data reproduction / minimal code fix

The saved official TWSE STOCK_DAY1303 October response has15 bars2026-10-01 through10-22. Eight dates overlap the265 native saved adjusted rows, through10-13. Every shared OHLC satisfies adjusted=raw*storedFactor within.001 and every volume matches exactly.

Before: adjustedWindow rejects all265 because257 dates precede the bounded raw response. After: validate the full published shape/order/identity/revision first, omit only the prefix before raw begins, and require exact raw pairing for every returned day. Never trim the published end: the saved factor1 anchor must still be available and validated. Internal gaps, wrong OHLC/volume/factor/revision, wrong stock/market, and missing anchor still reject. No new factors or bars are generated.

Result:0 ->8 accepted bars,2026-10-01 through10-13, complete=false, ADJUSTED_VALID_PERIOD_ONLY. Published period and omittedPrefixCount are retained as metadata. This reproduces a real bounded-history defect; it does not prove this is the sole active failure in the inaccessible running1303 API. It also does not establish that all265 rows are paired against raw data.

Only lib/adjusted-window.ts changes at runtime in both sites. Tests and public market fixtures reproduce the real storage/official-month intersection. Raw/adjusted/raw day/week/month views preserve modes, available end dates and unadjusted volume. The8 post-event prices legitimately equal raw at stored factor1; no raw fallback is substituted. Long-period MA values are not manufactured from8 bars.

## Requested stocks / control / live acceptance

| Case | Stored evidence | Raw evidence | Accepted real replay | Formal Source/Locked API + phone |
|---|---|---|---|---|
|2330|0 adjusted rows at saved complete inventory; no revision|Saved official October response available; full active D1 history count unknown|0; unavailable stays null|PENDING|
|1303|265 through2026-10-13, version above|15 official October days through10-22;8 exact matched stored days|8 retained days; partial; no DB update|PENDING|
|No-recent-action listed control|Not established; absent action cache cannot prove event-free status|No complete independently verified action-coverage receipt selected|NOT_TESTED|PENDING|

Existing prior inventory also records6949 as a real event sample (258 saved adjusted rows; official20:1 face-value change dated2026-09-07), but it is not an event-free control and is not substituted for one.

This session has no supported authenticated formal Sites HTTP executor/browser. Existing CONNECT403 is an executor proxy failure, not Source API403 or proof of Reader rejection. No unsupported proxy, diagnostic activation or owner repeated test was used. Native D1 reads and offline actual-data replay are reported separately from API/phone acceptance.

## Checks / release gate

Source and Locked each10/10 relevant tests pass (5 saved-real-data tests plus5 existing synthetic boundary/UI-contract tests). Both Production Builds pass; git diff --check passes. These checks do not replace runtime acceptance. No source generation or formal adjusted write has been performed.

Do not publish merely because the partial-window fix passes. Remaining prerequisites: complete legitimate2330 corporate-event coverage; scoped adjusted-history write authorization with backup/recovery evidence if generation is needed; exact live raw/adjusted counts and reject reason for1303; formal signed Source/Locked and Safari switching acceptance. Existing generation dependencies must not be called merely because code is present.

Deployment retained:
- Source v61 / Revision23, appgdep_6ade8f4b6c9c81919a1f7ce6df3bee25, https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/
- Locked v32, appgdep_6adce9771f9c8191a5f647ea0152c505, https://stock-lens-deployment-probe.jacky-peggy-6679.chatgpt.site/

STOP after adjusted-K scope.
