# v69 / v38 — five missing sessions and bounded personal fallback

## Actual evidence
Owner reported missing2026-08-17,09-02,09-04,10-02,10-23. The four retained original T86 bodies before10/23 contain2330 and nonzero totals; see source-evidence.json with URLs and hashes. They are not current Sites HTTP responses, and cannot identify the user's unnamed stock. There is no retained10/23 original response. Do not classify every production date as caseA orB without the request/date/stock evidence. Platform latest100-event log cap omits the original five-date failures. User's expanded missing list proves those dates lack trusted records, not the upstream failure category.

Actual Source production log2026-11-04T12:19:28.110Z,request0b47a553c76896e61547eecff07115b4:personal_finmind_http,TaiwanStockPrice6173,HTTP403,FINMIND_HTTP_403. Earlier v67 had HTTP200/API200,101 rows05/28..11/04. Thus reachability/entitlement is intermittent, not restored full-market coverage. MIS and Yahoo not enabled/tested: private personal use does not establish this site's automated API/display entitlement; Yahoo official terms prohibit automated collection without prior express permission. No proxies/IP rotation/cookies/forged credentials.

## Reproduced defects and fixes
1. Transient503/timeout/redirect rejection cached for60seconds: evict rejected transient Promise. Keep401/403/429 short cooldown, so this is not unlimited retry. This was a short cache, not proof of permanent attempted-date storage.
2. HTTP200 with invalid dated schema was cached15minutes. Invalidate raw response when normalization fails. A valid report missing/quarantining the requested stock now invalidates that date's raw/day/edge caches; next bounded request can see a corrected report. Preserve all successful per-stock progress.
3. TWSE date-local redirects stopped older dates. Continue other TWSE dates; retain failure and return partial. OTC-wide redirect and auth/rate errors still stop. attempted is local to a single run and resets on reentry; it is not saved as failed history in Cache API.
4. TWSE TimeoutError/selected5xx/307 and missing/invalid stock rows can use existing authorized personal FinMind range adapter. Alternate rows must independently validate identity,date,groups,integer buy/sell accounting. They never become synthetic zeros. FinMind403 on price is scoped to that dataset;429 remains provider-wide, transient failure scopes to the requested key.
5. Personal OTC quote fallback is attempted immediately after eligible official failure, before slow monthly/retained reconstruction. Failed alternative remains observable; no permission or data validation is relaxed.
6. New raw/day/client/Locked Reader keys usev69 (currentprogress protocol alreadyv67). Verified progress staysv67 to retain the good55days; no failed rows are stored there. Reusing the requested literalv67 for newly changed response caches would not invalidate existingv67 entries.

## Verification
Initial new5 tests reproduced3 failures; after fixes9/9 specific recovery tests pass. Synthetic exact five-gap55→60 remount test proves retry/control behavior only, not real market completion. Four retained official nonzero2330 reports are tested separately. HTTP200/statOK with stock absent is still partial, not affirmative zero activity. Explicit reported numeric zeros remain valid through normal validators.
Source257/257 related tests; Locked52/52; signed Reader/login/quota cross-version18/18; both Production Builds pass. Source TypeScript127 existing and Locked137 existing, zero added. Changed-module lint has zero new diagnostics; project-wide debt is not claimed fixed. Commands and compressed logs retained. One initial Locked test failed because its required counterpart checkout environment variable was missing; the same test passes with the correct counterpart, no assertion weakened.

## Release and limits
Source base0263427d19fa1b25feb6f2c5eb50990467ef1063 v68; Locked basef60f9fe658fd60db4f5d0625139b3f24a4d32835 v37. Save new versionsv69/v38 rather than overwriting oldv67/v37. User authorized release. No SQL/schema/binding/config/secret/member/HMAC/quota changes, no D1 mutation commands, no Writer/Automation enablement. This does not assert platform backups or migration journal evidence.
Real five-date recovery, actual institutional FinMind success, full OTC market and Safari are still pending. Runtime403 is an actual remaining source/access blocker, not repairable by fabricating zeros or weakening validators. No full market scan or paid datasets. Private individual research guard retained.

Rights references: https://www.twse.com.tw/zh/products/information/qa.html ; https://legal.yahoo.com/us/en/yahoo/terms/otos/index.html ; https://finmind.github.io/CommercialUse/ .
