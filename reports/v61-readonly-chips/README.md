# v61 read-only chips hotfix and Locked v33 verification

## Scope and result

New isolated branch `hotfix/v61-readonly-chips`, exact base Source v61 `b48b9386bd27cf593d4e4fee3a0a495f71083cdd`. Selective extraction from #73 `359e3cb4a154b2c6bffc939ffbf48dc0f699d5e8`, no cherry-pick of whole ancestry. #73/#74 unchanged. No Source Save/Deploy or formal database/configuration/Secret operations.

Includes existing official TPEx price fallback (primary403 or /errors -> one fixed official daily-close endpoint;429 stops), bounded ordinary-stock parsing and verified official Change fields, institutional pagination/client resume, shared verified Cache API progress, strict per-period completeness and914 daily-net-share ratio, D1 Reader/calendar/identity guards, retained snapshot merging and minimal existing institutional UI integration. Keeps the three already-tested #69 TWSE previous-session cache/failed-promise/calendar repairs inside the shared official-online module; these are read-only price-reference safeguards, not a new updater.

The 13 earlier persistence/update-control modules were not copied or modified. Modules absent from v61 remain absent. Worker, actual Source Reader entry, hosting/build config, environment allowlist and all daily/adjusted/minute chart UI/state remain exact v61. Source native publication-head/Writer additions and adjusted-K changes from #73 are excluded. Thus this is not a substitute for either full #73 persistence or full adjusted-K candidate.

`institutional-history-store.ts` contains pre-existing Writer helpers, but every function except read/merge is identical to v61 (AST function-text regression). No new D1 mutation, initialization, scheduler, member or transaction-record write introduced. The unchanged Source Reader SQL capability blocks mutation/member reads and all batch/exec calls; actual signed Reader/Locked replay also asserts no SQLite mutation. Cache API put is explicitly transient market-data caching, not D1 durability. No new provider or experimental Headers activation; unused fetch-injection change was removed.

## Locked formal verification

Native get_deployment_status/get_site_version/get_site agree: v33, commit `a51074edbad2621723724934bf9f6ece1dfd351b`, deployment `appgdep_6ae4e61a883c8191b8ac4bedb8679cc9`, status succeeded. Runtime environment revision4 is the unchanged configuration revision, independent of the saved code version33. Owner-private access retained; no automations, no D1 binding.

Direct serving-page/GET member/quote attempts were made using only supported Site service access, with no Cookie, member identity or forged user headers. Executor tunnel rejected CONNECT403 before a Site response. The saved bounded retry identified `Tunnel connection failed:403 Forbidden`; this is not an upstream Sites/API403. Response fields were never obtained. Runtime attempt record contains only safe exception metadata.

Service access is not a member login (Sites identity reference explicitly says it supplies no visitor identity). No real member session/credentials or supported authenticated browser available; no signup/analysis/charge/logout action was sent. Login/logout/permissions, formal HMAC, single/double charging and actual partial UI are **AUTH_BLOCKED / NOT_TESTED**. Publication metadata is VERIFIED; exact live serving bytes/fingerprint remain NOT_TESTED. Do not infer membership success from homepage200 or native deployment status. Source remains v61/revision23 and no restored60-day production availability is claimed.

## Offline verification

- Related source suites:167/167, including retained-real60T86dates,6→10→14 across fresh modules, cache expiry/tamper/identity rejection, missing-session completeness, official TPEx403/302/429, official Change, TWSE cross-day, retained snapshot/calendar Reader contracts and914.
- New hotfix boundaries:4/4 (13modules and entry/config/chart exactness; no migration/config changes; Writer-function immutability; actual Reader capability rejection).
- Actual formal-v61 Source code + actual Locked v33 code, and hotfix Source code + actual Locked v33 code:18/18 total (2parent tests+16subcases). Actual Source HMAC/response validation and actual membership/Gateway handlers using **local PGlite**; retained official HTTP payloads and synthetic faults. Tests cover anonymous, stale/replay/forged signature, quota0 after warmed cache, partial59/60, source failure/body tamper, logout and no erroneous charge. This is not formal Sites/member/PG verification or a successful-charge/repeated-charge production test.
- Production Build PASS; no Source deployment.
- Exact v61 same Node/dependencies comparison: TypeScript140→140, new0 (exit2); Lint1608errors/191warnings→1602/189, new0 (exit1). These are real v61 counts, not the earlier #73 baseline127. Full project static checks remain nonzero. Only newly imported annotations were tightened, no lint disable/rule or validation weakening.
- `git diff --check` PASS. Full commands and safe gzipped logs/hashes in validation.json. The source suites dropped the unrelated experimental Headers tests because that optional strategy is intentionally not transplanted.

Real retained TWSE/T86/selected TPEx samples are not current online market evidence. TPEx fixture has only3selected securities, not complete OTC universe. Calendar/resource faults, cache simulation, test membership and boundary fixtures are synthetic. Fund-health markup tests use SSR, not mobile/Safari. No phone/browser production verification performed.

## Corrections during isolation

First source suite:162/164. Both failures were test fixture coupling to the full persistence harness, unavailable in this v61 extraction. Replaced by `readonly-reader-harness.mjs`, which never configures Writer secret/recovery proof or performs updater setup. After this,166/167; remaining test assumed full adjusted/chart candidate byte identity. Replaced that obsolete full-release contract with explicit shared market/period emitted-JS equivalence and separate exact-v61 chart preservation, not by weakening value/HMAC/price assertions.167/167 PASS.

First new boundary run3/4: some excluded modules do not exist in v61; corrected test to assert absence remains absence, in addition to byte identity for existing modules.4/4 PASS. First lint delta exposed3new any annotations in imported code; replaced them with inferred/structural TS types and proved unchanged emitted shared validator code against Locked. New lint0. No membership, HMAC, validation threshold or formal settings changes.

## Remaining release gate

Source still binds original `DB`; this candidate does not remove it or prove hosted pending migration0. Tracked SQL/schema/journal/build/hosting files unchanged and generated build contains no SQL, but Sites can run hosted pending migrations before Worker upload. Actual hosted applied/pending journal, consistent backup, isolated restore receipts, rollback/resource/drain evidence remain **PLATFORM_BLOCKED** (Support#18294961; no invented reply). Read-only code does not override that platform release gate.

Progress cache holds validated stock histories for up to6h (anchor-day freshness15min), max16stock keys/60rows, best-effort regionalCacheAPI+isolate memory. Eviction, region, concurrent lost-update or changed anchor can require refetch. No unattended updater or permanent60-day guarantee. Official source302/403 can still block OTC. No promises of current complete market data.

Next step: review this precise candidate and obtain platform pending-migration/deployment/backup evidence; then obtain separate explicit Source release authorization. Do not re-enable diagnostics, Writer or Automation. Locked remains v33; Source remains v61. Rollback of future code does not imply D1 rollback.

SOURCE_SITES_RUNTIME_NOT_TESTED
BLOCKED_PRODUCTION_SAFETY
