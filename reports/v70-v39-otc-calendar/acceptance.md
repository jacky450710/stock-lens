# v70 / v39 — emergency calendar and owner-private OTC reads

## Root cause:2026-10-23 was an emergency closure
TWSE official announcement dated2026-10-22:115年10月23日集中交易市場全日休市，因薔琵颱風。Source:https://www.twse.com.tw/staticFiles/news/news/tsecnews/8a8216d6a0fa351b01a1638507940202.pdf . OriginalPDF downloaded HTTP200,113085 bytes,SHA25607cdb8663b36ad6a89f4568fd653f6bdb8c2699af60781187c1d8e77279cbd5f. Web reading of the same officialPDF independently confirms the text.

Earlier releases used the annual holiday response and missed this emergency announcement. Earlier inference that10/23 was a normal session was incomplete and is superseded. This is not an invented holiday based on empty T86. The bounded Codex T86 check returned200/applicationJSON/stat=很抱歉，沒有符合條件的資料!,61 bytes. Official2330 October STOCK_DAY returned200/OK/19 actual rows,with10/22 followed by10/27. These Codex HTTP results are explicitly not Sites Runtime results. The official emergency PDF supplies the affirmative closure evidence.

Source/Locked emergency registry now excludes10/23. Through10/30 the last5sessions are10/22,10/27..30; the60session window starts08/03 (previously08/04). Existing verified progress is retained; missing older sessions are fetched normally. No institutional zeros generated. Recalculated20/30/60dates are correct offline; production actual counts still require Reader completion evidence. Future unscheduled closures are not magically inferred from empty reports; this release records this specific verified event.

## Price and chart fixes
FinMind price fetch covers400 calendar days while institutions remain160. A validated longer in-memory price response can serve a narrower quote-date history read, avoiding a second request which could receive403. Cached short history remains clearly a partial period, not a claimed full year.

Anonymous Yahoo.TWO1y daily Chart fallback is enabled only in the existing Source owner-private personal-research guard. Symbol/exchange timezone/currency/arrays/OHLCV/timestamps/duplicates/future/known-closed-session checks remain strict. Whole-series vendor basis replaces older official prices when selected, including same-date switches. No concatenation of different price bases and no adjustment-factor generation. Source identifies provider-reported chartOHLC; this is not a claim of official unadjusted/corporate-action equivalence or verified StockLens adjusted history. Day/week/month and indicators use the selected same basis. Short weekly/monthly series do not claim warmed MA60/MACD.

MIS anonymous OTC batch fallback:25 identifiers/request,at most50catalogue candidates in2batches,not a complete active-market universe. Identity/name/exchange/date/time/OHLC/volume checks; last-trade missing does not become yesterday's price. v lots are converted to shares, tv is not mistaken for totalvolume. y remains an undated provider reference, not verified previous-close evidence. MIS live quote is noncanonical; it never becomes a fabricated daily/history candle. Quote-only failure remains unchargeable.

Neither MIS quote schema nor Yahoo Chart provides validated transaction amount. Turnover staysnull and these quotes are NOT inserted into the actual-value treemap. A separate collapsible OTC quote list near market status shows valid quote rows and dates,including in the OTC tab. No price-times-volume approximation. If MIS has no valid rows,one existing6173 Yahoo sample may be attempted; no Yahoo all-market scan. FinMind verified transaction amounts retain the existing partial heatmap path.

## Runtime and rights boundary
Owner explicitly authorized automated access for their own private noncommercial research. Both Sites remain one-owner private; no viewers/groups added. No claim of a vendor commercial/redistribution license is made. Calls use truthful StockLens researchUA,AcceptJSON,manualredirect,noCookie/Token/Referer spoofing or proxy. HTTP401/403/429 stops that provider for1hour; no access-control bypass. Bounded2active/40newcalls perisolate/hour,4.5seconds,2MB,24cachekeys. These are isolate limits,not a globally atomic provider quota.

Yahoo/MIS are price sources only. They cannot repair missing institutional buys/sells,revenues or financial statements. Existing per-stock FinMind institutional requests remain separate; no globalinstitutional scan or new zero filling. Formal provider success and visible multi-stock/candle results require actual post-release native logs/browser evidence. Enabled fallback code is not equivalent to a working upstream.

## Offline verification
Source257/257 related tests;25/25 targeted tests (some overlap),Locked52/52,cross-version signed Reader/member/quota18/18;both Production Builds pass. Prior3Source/1Locked calendar assertions were updated to the verified emergency announcement,not weakened. Real official emergencyPDF and Octoberprice body are separate from syntheticYahoo/MIS/failure fixtures. Full year synthetic series exercises daily/weekly/monthlyMA/KD/MACD; not a real provider/browser validation.
TypeScriptSource127/Locked137 existing,zero added. Changed-module Lint zero added,existing debt remains. gitdiffcheck passes. Shared module byte hashes match.

## Release safety
BaseSource43bc50b713248d8766ed0af19c20fa78fd2bbe5e(v69),Locked431457f4abb9b56fd6c96f5d3900f021c695309f(v38). Expected releasev70/v39. No SQL/schema/binding/environment/Secret/member/HMAC/quota/Writer/Automation change. No D1 mutation commands. Private Source→existing signed Locked Reader only; Locked does not call vendors directly. Rollback both previous code versions together if calendar guards differ. Native migration/backup capability is not inferred from unchangedSQL.
