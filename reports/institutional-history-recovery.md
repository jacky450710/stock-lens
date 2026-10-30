# Institutional history recovery / release safety — 2026-10-30

## Scope and bases

Source base: PR70 HEAD389e57c8f0f9851415b3a3c28e7961f7ae0d6cf1 (contains PR69, TPEx403/302 fallback and opt-in Header transport).
Source branch: fix/institutional-history-recovery. Locked base: PR67 e6da16c7faa2554da91028c95089d55df938dbf8; Locked branch: fix/locked-institutional-history-recovery.
No merge, Sites Save/Deploy, production settings/Secrets/D1/migrations or Writer/Automation changes.

## Confirmed program defects and fixes

1. `onlineInstitutionalHistory` returned `TPEX_DATED_INSTITUTIONAL_SOURCE_UNAVAILABLE` before consulting the existing shared official dailyTrade path. Both markets now use `officialInstitutionalPage`, bounded to four missing dates / two concurrent reads per request. Existing normalized date cache and read-only boundary retained. Removed duplicate TWSE date fetch/failed-Promise cache. Retained row identity, market, source, integer-share accounting and conflicting dates are checked; returned missingDates cover the actual verified60-date calendar. This repairs the code path, not official TPEx connectivity.
2. Browser continuation did not classify actual `OFFICIAL_PUBLIC_TIMEOUT` as transient. One missing date could truncate the rest of60sessions. It now reads other unattempted dates (maximum20pages, each date once/run), preserves successes/errors and resumes missing dates on re-entry. HTTP429/403 remain stopping conditions, not reasons to fan out. The existing visible foreground recovery can wait65seconds and retry once for its explicit transient allowlist; no background/unattended claim.
3. Calendar length60 alone was insufficient: duplicated/unsorted dates, a wrong anchor or duplicate page rows could reach the client. Added strict date set/order/anchor/page checks and cross-page market consistency. Period aggregation rejects conflicting duplicate dates and mixed markets; full status requires verified aligned calendar and every expected row.
4. The former five failing period tests expected30syntheticdays to fill every current window (including60), omitted required total accounting, and asserted obsolete UI wording. Fixtures now include60explicitly synthetic calendar entries with exact totals; missing dates invalidate only affected windows (one-day may legitimately remain complete). Cards are checked against actual completeness, rather than deleting the integrity check. Existing saved canonical snapshots still fail closed when no calendar is verified. Temporary compiled test outputs are removed immediately.

## Five-window / 914 semantics

All60/20/10/5/3 windows slice the same verified daily series. Returned complete totals equal foreign+trust+dealer sums. Partial observations remain partial; `total` and model verdict are null, and missingDates are explicit. Same7rows in10/20windows can truthfully yield the same observed subtotal; the fix is to fetch missing sessions and withhold complete-window conclusions, not force unequal numbers.

`institutional-net-ratio.ts` calculates sums of positive and negative DAILY NET shares separately for each investor and total. It labels `basis:daily-net-shares`; it is not gross official buy/sell volume. Ratio=positiveNet/negativeNet only for complete windows with a nonzero denominator; threshold>=2 only then. No sell observations yields null ratio/verdict, never Infinity or assumed success. Source/Locked period cards expose that basis; the decision model receives the same window model via netRatio914. No new proprietary or trading recommendation rule is invented.

## Evidence boundaries

`institutional-history-recovery-evidence.json` contains exact dates, per-window sums and ratios for2330/1802/1303 from retained official60T86responses. This is isolated replay, not new official acquisition or production history persistence. A single timeout after seven received rows is replayed: continuation reads59distinct actual dates, records the missing day, and next entry uses two bounded pages (anchor recheck plus one missing date) to complete60.

TPEx test exercises actual calendar/dailyTrade/normalizer code with explicitly synthetic24-column rows: first four dates then next four, no TWSE substitution. No retained official60-day OTC institutional set is available here. Real TPEx403/302 access and coverage remain unverified. No source data, transaction day or gross buy/sell figure was fabricated for production.

Common client/period/model/card code is byte-identical in Source and Locked candidates. Actual Source/Locked loaders consume the same retained60-session replay. Source owns upstream acquisition; Locked still uses the existing Source HMAC Reader and its member boundary. No membership/quota/HMAC contract changed.

## Formal safety evidence (read-only)

Native metadata: Source v61 / Revision23, commit b48b9386bd27cf593d4e4fee3a0a495f71083cdd, deployment appgdep_6ade8f4b6c9c81919a1f7ce6df3bee25 succeeded. DB viewer reports binding DB,26tables, no omitted identifiers. Locked v32 / Revision4, commit2533646d0405679c83b349ed109b6289c01b2be8, deployment appgdep_6adce9771f9c8191a5f647ea0152c505 succeeded; viewer reports no D1 bindings.

The table-name viewer does not expose full DDL/indexes/migration journal or pending migration status. Pending status remains UNKNOWN, never assumed empty. Tool catalog exposes no complete backup/export or isolated-restore operation. No recovery receipt/support reply was supplied. Sites storage contract says hosted migrations run before Worker upload, and a failed deploy may already have applied migrations. Unchanged migration files do not prove safe hosted deploy. No further repeated tool exploration performed.

Safety: bindings VERIFIED; migration files unchanged locally VERIFIED; hosted pending migrations / complete backup / isolated restore / DB-safe deploy and DB rollback PLATFORM_BLOCKED. Application rollback alone cannot restore a DB changed by deployment. Case18294961 still requires actual platform evidence. This is the formal deployment block, not a reason to stop isolated code engineering.

## Legacy wider-suite failures

The exploratory eight-file suite (`official-analysis-datasets`, `three-data-chains`, `five-repairs`, `flow-analysis`, `fund-health-beta`, `stock-detail-round2`, `gatea-consumer`, `v2-runtime-blockers`) produced54pass/30fail both before and after at unchanged base389e57c; failure names match. Detailed names are in the validation manifest. They include legacy tests requiring writes blocked by Source read-only protections, obsolete snapshot/news/member/ETF expectations and heatmap markup assertions. They are not new regressions and not marked PASS. Fixing them by opening Writer/auth or changing unrelated news/ETF behavior is outside this authorized repair. The five specifically requested institutional-period failures are separately repaired and pass.

## Release conditions / rollback

CODE_VERIFIED / OFFLINE_TESTED only for covered cases. SITES_RUNTIME_VERIFIED=false; PRODUCTION_VERIFIED=false; BLOCKED_PRODUCTION_SAFETY.

Before release: obtain platform migration/recovery evidence, review exact candidate artifact and safe rollback, then request the explicit final deployment authorization required by this task. Only after that run actual Source/Locked official data, date/coverage, HMAC/member/quota and UI checks. No claim of current official TPEx recovery or daily automation enablement.

Rollback candidates by reverting their commits; no production rollback is needed now. Do not delete checkpoint/data or apply reverse SQL. Keep PR62 fixed and Writer/Automation off.

## Final validation

Source related regression198/198, Locked period suite6/6; no skipped tests. Both Production Builds PASS. Typecheck127 existing diagnostics, exact normalized baseline match (new0). Full lint1670errors/196warnings versus1674/197 baseline: new0; four obsolete duplicate-code any diagnostics and one unused test import removed. Diff checks PASS. Exact commands/log hashes and the30matched legacy failure names are recorded in `institutional-history-recovery-validation.json`. Formal production deployment remains unapproved and NOT_EXECUTED.
