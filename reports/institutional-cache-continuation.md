# Institutional six-day plateau / bounded cache continuation

Base Source PR71 5bea626ca6d7cea3259136e04d0e0e16491a9e8a. No deployment or formal DB mutation.

## Answers to the three reported questions

1. There is NO six-day limit. `onlineInstitutionalHistory` performs at most4missingdates per main analysis call; `officialInstitutionalPage` returns at most4dates, concurrency2; the client permits20pages. Per-date upstream timeout was3500ms (calendar2000ms; latest publication4500ms; existing Locked Reader budget16000ms). A cold4date page can spend approximately7s on its two date batches, plus calendar/latest/transport overhead, so timeouts are plausible. Six may represent prior observations plus one bounded batch, but there is no real failing10/26 or10/27 response evidence here to prove the exact live cause. Never infer that six days is an intentional successful completion.
2. No formal D1 history write occurs in this path. Before this change, browser continuation memory survived only SPA remounts; Worker observed/day/public-response caches were isolate-local15minutes, plus best-effort normalized date CacheAPI15minutes. A full refresh/redeploy/isolate change could lose the stock aggregate checkpoint. It was incorrect to describe that as reliable persistent accumulation. No KV is configured by this change.
3. Keep the existing bounded multi-request native Sites pipeline; do not invent a TWSE multi-day API. This candidate adds verified per-stock/market/anchor CacheAPI progress with six-hour historical row TTL,15minute latest row TTL, original source/fetchedAt and hash/identity/accounting checks. Main analysis consumes that aggregate before choosing4missingdates. Each history page reuses verified stock rows and accumulates successful rows only. On foreground re-entry the client requests one known missing date first instead of redownloading an anchor page; Source allows one uncached date a finite6000ms budget, while cold multi-date requests retain3500ms per date. No infinite timeout or extra automatic retry. All official guards and current Writer refusal remain.

## What was actually changed

- `institutional-progress-cache.ts`: bounded16aggregate memory entries /60rows each; optional existing CacheAPI; no DB/env/job/member access.250kB/1s bounded cache-body read; hash, identity, date and integer-share checks. Cache errors or corruption discard the cache, not validation. Cache expiry is based on ORIGINAL row fetchedAt, not last progress-save time. No stale refresh pretending to be a new official download.
- `official-institutional-page.ts`: read/write verified progress; cached sourceChecks use httpStatus=null / cacheMode=verified-stock-cache, never fictitious HTTP200; adaptive single-uncached-date deadline. Existing official full-market per-date parser/cache/guards reused.
- `official-analysis-datasets.ts`: include verified stock-cache rows in main-analysis historical merge, then query actual missing dates only.
- `institutional-history-client.ts`: resumed first request selects one missing date; Source still revalidates current official calendar/anchor. max20pages and one attempt/date/run retained.
- Locked counterpart copies ONLY the shared client change. No new external direct fetch, HMAC entitlement or query option.

## Cache limits (not hidden)

This is not durable persistence, not a database backup and not a reliable background job. CacheAPI may be unavailable, evicted, region-specific or lose concurrent-isolate aggregate increments; no atomic CAS/global lock is claimed. Existing per-date caches make recomputation possible, and every missing date remains explicit. Key includes exact published anchor, so a new anchor/cold isolate/expiry can require backfill again. All-source failures or permanently missing official dates cannot be made complete by caching. Full durable daily accumulation still requires the original D1 recovery/migration gate; this task did not bypass it. Latest-row15minute TTL allows revalidation; older revisions may remain cached up to6hours with their true fetchedAt.

## Evidence / exact version distinction

Native metadata at inspection still reported Source v61 / Revision23 commit b48b9386bd27cf593d4e4fee3a0a495f71083cdd and Lockedv32 commit2533646d0405679c83b349ed109b6289c01b2be8, both succeeded. These are NOT PR71/#72 candidates. Thus the user's reported deployment cannot be confirmed as these candidates from available platform metadata. No formal HTTP or missing-date failure was reproduced here; no claim to have recovered10/26/10/27 live records.

## Offline acceptance

`institutional-progress-cache.test.mjs`5cases: actual retained60T86responses across15fresh Source modules; reloaded main analysis reads all60with zero additional dated official fetches (calendar can still be fetched); six verified days increase to10then14across module reloads; corrupt/wrong-symbol/expired cache rejected; one-date6000ms / multi-date3500ms asserted. Full-date fixture ends2026-10-22, NOT current live10/30proof. Cache API and HTTP transport are controlled test substitutes, not Sites runtime evidence. Official payloads are retained real fixtures; fault/timing scenarios are synthetic.

Full related suite208/208 PASS, zero skipped, including actual Source/Locked candidate parity and TPEx/TWSE/Reader protections. Both Production Builds PASS. Typecheck127existing diagnostics,new0. Lint1668errors/194warnings unchanged,new0. Diff check PASS. Exact command list and log hashes in institutional-cache-continuation-validation.json. No global project test/typecheck/lint PASS claim.

No schema/migration/binding, Writer, Automation, member, Secret, production setting or official Header-default change. No merge/Save/Deploy. Rollback by reverting candidate commits; no DB rollback is needed because none was changed.

CODE_VERIFIED / OFFLINE_TESTED only. SITES_RUNTIME_NOT_TESTED / BLOCKED_PRODUCTION_SAFETY. Need separately authorized safe release and actual Runtime coverage/error/cache validation before calling the site restored.
