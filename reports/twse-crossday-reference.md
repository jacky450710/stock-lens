# TWSE cross-session reference repair

Base: formal Source v61 commit b48b9386bd27cf593d4e4fee3a0a495f71083cdd. Independent minimal branch; PR62–67 unchanged. No deployment or production database/settings changes.

## Production facts vs unknowns

Existing logs (86 events returned, limit100; not a guaranteed complete trace) show price:TWSE officialDate2026-10-27, HTTP200,1248 valid OHLCV rows, PREVIOUS_CLOSE_UNVERIFIED1248,2330 price2400. Prior request MI_INDEX also HTTP200 but URL query/body/rejection reason absent. Thus previous reference enrichment failed; the precise live cause (wrong returned date, schema rejection, missing data etc.) is UNKNOWN. HTTP200 is not proof that 10/26 closes exist. User's1091 is the displayed catalogue-filtered universe, not the provider1248 rows; its valid reference count cannot be derived from logs.

| Check | 2330 | 2308 | 2408 |
|---|---|---|---|
|10/26 close exists|UNKNOWN|UNKNOWN|UNKNOWN|
|10/27 quote exists|CONFIRMED 2400|UNKNOWN|UNKNOWN|
|formal previousClose/date|UNKNOWN (aggregate reference failure)|UNKNOWN|UNKNOWN|
|priceIntegrity rejected valid dated reference|not proven; excluded in isolated valid-pair replay|same|same|
|cache loses successful prior publication|CONFIRMED code/replay|shared path|shared path|
|heatmap removes valid reference|excluded in isolated replay; live UNKNOWN|same|same|
|only current fetch without prior fetch|excluded: code fetches dated prior; logs lack date parameters|same|same|

Not claiming the user's 10/27 data is intraday: logs give report date, not a verified market-session publication status.

## Reproduced defects and minimal repair

1. Latest publication cache is overwritten at the next session and expires in120s; successful daily publication was never retained as a dated prior reference. A new dated HTTP failure made all stocks grey despite an already verified previous publication in the same isolate. Preserve at most3 dated official daily records for24h, independently of latest TTL; still require exact previous date and official Change equals current close minus that close. No intraday feed or synthetic previous price introduced.
2. Failed prior promises were cached for120s, repeatedly rejecting even after latest refresh. Remove only the matching failed promise; retain existing market-request throttle and singleflight, no automatic retry loop.
3. Weekday-only predecessor incorrectly chooses an exchange holiday. On failed predecessor read, consult existing official calendar once; only fetch a different verified session. No arbitrary walking backward. If calendar unavailable preserve original precise rejection reason.
4. Namespace TWSE price edge cache separately so older grey cache entries cannot mask candidate logic; other datasets unchanged.
5. Add safe twse_previous_unverified reason/date log. No headers, account IDs, cookies or credentials.

No global validation loosening. Wrong-date HTTP200 still fails. An old market date cannot overwrite new publication. Existing colors/area/TopN use unchanged heatmap/priceIntegrity paths. An unavailable cold-isolate source still remains unavailable; memory is not cross-isolate durable storage.

## Evidence / verification

- Existing v61 baseline: new focused tests 2PASS/2FAIL; failures are lost dated reference and repeated-session continuity.
- Candidate: focused plus affected official-online tests15PASS/0FAIL.
- Production build PASS; git diff --check PASS.
- Genuine retained official10/20,21,22 full-market payloads, not new10/27 data:1242 price records,1238 verified references,4 unverified. Catalogue-filtered heatmap1084 (verified count in test log); prices/turnover not changed.
- Samples2330/2308/2408 use same dated prior and quote path; no ticker-specific repair.
- Holiday scenario explicitly synthetic calendar over retained prices; no synthetic行情 claimed official. Three-day replay uses real dates10/20→21→22, not relabelled10/26→27→28.
- Wrong-date response, missing reference,3-session progression,late response,50/100/200/all invariance covered.

Formal10/26→27→28, weekend/real closure publication,1091 per-stock reference coverage, actual iPhone and Locked live results remain PENDING. Need authenticated formal read response or saved safe fields for the3 stocks and full reference counts. No diagnostics activation or manual user test requested.

TPEx independent SOURCE_BLOCKED: retained existing logs show302/error page; no new TPEx request or repair in this round.

D1 writes0; migration0; Writer/Automation/Secret/member/HMAC unchanged. Locked needs no compute change: existing Source HMAC Reader transports the same Source heatmap; live consistency not tested. Current production remains Source v61/Revision23 and Lockedv32 as last verified, not freshly re-deployed.
