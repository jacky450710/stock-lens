# v67 / v37 — personal research fallback and continuation integrity

## Scope and rights
Owner expressly confirmed both sites are for their own noncommercial research. Both Sites have one owner and no additional viewers/groups. FinMind Free individual-stock datasets only; no token, subscription, paid all-market query, Yahoo, MIS, proxy, or access-control bypass. TPEx official paths remain first. Official failure is not evidence of domain-wide WAF intent.

References reviewed: https://finmind.github.io/CommercialUse/ ; https://finmind.github.io/Pricing/ ; https://finmind.github.io/tutor/TaiwanMarket/Technical/ ; https://finmind.github.io/tutor/TaiwanMarket/Chip/ . Public/commercial sharing needs a separate rights review. Free provider entitlement and actual HTTP availability remain unverified until native Runtime results exist.

## Confirmed code defect
A late secondary refresh could overwrite larger validated institutional continuation state. Completion did not consistently clear needsInstitutionalRefresh. New shared reducer retains verified progress, checks identity/calendar/share accounting, recalculates periods and flow, and rejects conflicting or older data. Exact missing dates are expandable in the UI. Four confirmed 2026 closures guard stale calendars, but are never substituted for a complete official calendar. Missing rows are never zero-filled or removed from expected sessions merely because an API failed.

## Missing-day evidence
The user's reported 2026-10-27..30 four-day window compared with the verified holiday calendar gives latest five sessions 10/23, 10/27, 10/28, 10/29, 10/30: missing 10/23. This is an inference from the reported window, not a complete production expected/actual capture for every stock. Prior bounded logs for 3665 contain older successful dates only; the platform's 100-event cap prevents proving a common upstream cause. New normal continuation responses/logs include per-period expectedDates, actualDates, missingDates with scope source-verified-progress. This is not permanent audit storage.

## Personal fallback
Source only: fixed anonymous api.finmindtrade.com individual price/institutional range endpoint, 160 calendar-day bound; 4.5s deadline; 1.5MB; 2500 rows; two active calls; 20 calls/hour per isolate; coalescing and 30-minute bounded memory/Cache API. HTTP/API 401/403/429 cause one-hour backoff. Other failures cause one-minute backoff. These limits are per isolate, not a globally atomic provider quota. No D1 persistence.

OTC price source, date, raw OHLCV, actual turnover and share units remain explicit. Corporate/reference conflicts remain neutral/unverified. Buy/sell/net are derived from actual four investor groups, never invented absent categories. Mixed incompatible institutional bases cannot produce complete period claims. Price history remains raw; no adjusted factors fabricated.

Heatmap fallback only contains actually requested securities (up to eight), marked partial. When empty, one bounded initial 6173 query is allowed; this is not an all-market scan or full-market recovery. No price-times-volume turnover estimate. Signed Locked Reader receives the same normalized Source records; Locked does not directly call FinMind. Cached response is not labelled fresh network success.

## Offline evidence
Source 256/256 related regression tests; final FinMind metadata follow-up 6/6. Locked related 47/47 plus new reducer 5/5. Source66/Source67 with Locked37 cross-version auth/HMAC/quota/partial-data tests 18/18. Both Production Builds pass. These are isolated fixtures/mocked HTTP, not actual provider connectivity or hosted membership validation.

TypeScript baseline/current: Source127/127, Locked137/137; new diagnostics zero. Lint baseline/current Source1667/1663 errors and194/194 warnings; Locked1298/1294 errors and168/168 warnings. Four obsolete imports removed per site. Whole-project TypeScript/Lint still fail with existing debt; not claimed clean. Shared modules match by byte hash. git diff --check passes. Exact commands and compressed logs accompany this report.

## Production boundary and rollback
No SQL/schema/binding/environment/secret/member/HMAC/quota/Writer/Automation changes. Source base12cf87e14daa67b47ab94aec1a2bcc019a2b469d (v66), Locked base4318d06760ed873e6194373291b153c3e1f497dd (v36). Publication uses prior Owner authorization. Writer and Automation remain disabled. Cache prefixes move to v67; prior cache data is not deleted. D1 publication storage keys are not renamed. Rollback is previous saved code version; not database rollback. Native migration/backups remain platform evidence limits, not inferred from unchanged SQL.

## Acceptance remaining
Actual FinMind HTTP success, returned dates/records, OTC full-market coverage, per-stock 60-session completeness, hosted login/quota flows, iPhone/Safari rendering remain NOT_TESTED until separately evidenced. Browser tools are unavailable. No fabricated screenshots or full-market claims. Deployment receipt will be recorded separately with native IDs and results.
