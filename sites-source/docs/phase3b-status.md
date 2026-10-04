# Phase 3B targeted repair

Baseline: deployed V31 edbe113d1281e8929c918b21c8aa99792d9993c1, checkpoint-phase3b-v31.

## Observed upstream failure
GET https://api.finmindtrade.com/api/v4/data
Parameters: dataset=TaiwanStockPriceAdj, data_id=2327, start_date=2019-09-08.
HTTP 400. Body: {"msg":"Your level is free. Please update your user level. Detail information:https://finmindtrade.com/analysis/#/Sponsor/sponsor","status":400,"token_tail":""}.
Anonymous source access level is insufficient. This is not missing price history and is not a weekly/monthly endpoint error. Yahoo daily fallback probe returned HTTP 429. No authorization bypass or manufactured factors.

## Changes
- upstream-data: preserve request error type/status/sanitized body for server logs; no credential logging.
- history-view: history-v3b.1 cache; validated adjusted daily only; existing Yahoo daily fallback; REQUEST_FAILED distinct from DATA_UNAVAILABLE; weekly/monthly reuse daily.
- page/chart-range: calendar month/year ranges; same selected range across raw/adjusted; friendly loading/error and explicit retry, no raw error text. Loaded-history bounds visible.
- Shared core only. Trial V13 iframe uses same published main core. No membership or quota changes.

## Verification
19 targeted tests PASS (real stored 2308, 2330, 2344, TPEx 6488 series; aggregation, indicators, cache identity, raw validation, refresh, classified HTTP400/429/500/timeout, redaction, leap-year range cutoff).
Browser preview: day 3/6 months/1 year; week 1/3/5 years; month 5/10 years/all visible. Selected all preserved on adjusted switch. Old bar-count options absent.
Build PASS. Typecheck FAILED: pre-existing Cloudflare type declarations, D1Database/Fetcher, nullable live-price diff, server-snapshot implicit-any errors. No newly introduced type errors reported.
Adjusted live success and actual recent corporate action comparison UNVERIFIED: source authorization/rate limit prevents claiming PASS. iPhone timing/auth/5-use end-to-end UNVERIFIED. Existing valid OHLC/technical formulas untouched.

Post-deploy targeted verification found 2327 2018-04-27 all-zero OHLCV (no trades) and 6488 2015-09-09 open71.01 < low71.51 in FinMind raw response. history-rows skips zero/no-trade placeholders and retains only the continuous validated tail after malformed traded bars, logs rejected dates and warns UI. Never changes Phase1 canonical validation. Removed legacy bar-count wording also from pattern help.
