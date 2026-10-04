# Dual Track 01

Base deployed V40 11d1039, Trial V13. Checkpoint 69185ca retained. Unpublished experimental API/history/reader changes at c4a2caa are preserved there and excluded from this publication; those three files restored to V40.

## Track A — BLOCKED
Successful existing path: refreshAnomalyUniverse -> officialLatest -> latestValidTradingDay / marketSourceProxy(kind=tpex-institutional) -> parseTwseT86 / parseTpex -> toChipRows / mergeHistory -> stockAnomalySnapshot and writeSnapshot -> readInstitutionalStock -> stock-summary / stock API -> analyzeFlow.
Storage: D1 data_snapshots + data_snapshot_chunks; keys institutional-history:official-v1, institutional-history:stock:{symbol}, institutional-anomaly:{version}:stock:{symbol}. Official cache 15 min, reader cache 30 sec.
TWSE existing latest resolver already calls the same date-parameterized T86 path that was blocked last turn. No different successful historical TWSE implementation found. TPEx existing proxy ignores date and calls latest-only openapi/v1/tpex_3insti_daily_trading. Existing resolver finds only latest institutional date; it does not supply a verified five-session institutional calendar. Existing historical FinMind ingestion is not substituted for official date verification.

2308 live API HTTP200: last eight saved dates 2026-09-03,04,07,08,09,10,11,18. Candidate gaps 09-14..17 NOT declared verified missing dates. 4104/6488 live read attempts HTTP403; no access bypass attempted. Previous user-confirmed incomplete histories retained as Before. Official expected five-session set remains UNVERIFIED for all three. No official re-fetch on failed path, no records inserted, no rebuild.

Bug prevention: analyzeFlow now requires a separately verified institutional date set, five complete dates ending at institutionalDataDate, before returning rolling sums. Existing production resolver supplies none, so 5D is honestly unavailable, including for other symbols until their calendar is verified. Latest daily values remain available. No dates inferred from prices, weekdays or last five rows.

## Track B
One FundHealthBeta card, existing data only, same Core. Canonical daily values, existing VALID anomaly records matching date and net, descriptive same-day quadrants, unavailable five-day state. No new APIs or fetch/effects. Three production files differ from V40: lib/flow-analysis.ts, components/stock/fund-health-beta.tsx, app/page.tsx.

Tests: 8 targeted PASS using saved real canonical fixtures for 2308/4104/6488/2330/6182, plus explicitly synthetic helper unit inputs. This is NOT live backfill verification. Browser/iPhone timing UNVERIFIED. Added upstream requests 0 by implementation. No measured whole-page speed claim.

Build and deployment results recorded in conversation after this checkpoint. Trial wrapper remains V13; iframe reuses published unlocked Core without a second deploy.
