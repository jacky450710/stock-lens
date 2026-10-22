# Stock analysis continuity — 2026-10-22

## Evidence and limits

Owner requests for 1802: Source Worker logs show `/api/quote` HTTP 200 and GET `/api/stock` + `/api/stock-summary` HTTP 503 (approximately 77–97 ms). This was not a POST rejection; logs do not include the response body's errorCode, so the historical runtime's exact exception cannot honestly be identified from these logs alone.

The pre-fix Source implementation is reproduced rejecting a valid OHLCV series solely because old undated change/changePct metadata fails the raw publication gate, while the same symbol's Remote quote succeeds. It also treats missing dated references as a whole-stock failure, clears analysis on history lag, and routes lightweight summary through full analysis. These confirmed code defects explain independent quote/full-data failure paths; they are not a claim that every old 503 had the same cause.

## Changes

- Shared `stock-analysis-data` adapter normalizes optional legacy reference metadata with existing priceIntegrity/assertDataset. Unknown reference/change becomes null, never zero. Core OHLCV/date/identity/order/duplicate failures still reject.
- Source can reuse independently published detail raw history if the primary snapshot is absent. No bar is created from a quote.
- Verified latest quote and retained history have separate dates. Missing remote/reference history retains computed historical analysis with an explicit reason and `analysisChargeable=false`.
- Summary is a separate bounded resource, still authenticated for Locked. Seven aspects retain independent missing-data states instead of promoting missing scoring factors to normal ratings. Optional valuation/profile synchronous read failures and news errors cannot erase trusted history.
- Date contract: latestQuoteDate, latestQuoteSource, historicalLastBarDate, indicatorLastDate, institutionalLastDate, financialReportPeriod, analysisStatus, missingDatasets. Financial periods require verified EPS provenance, not the quote date.
- UI shows published Remote quote date separately from original stored update state; re-read is not described as a Writer update.
- Rolling deployment protection: an old Locked HMAC client cannot receive a non-chargeable partial primary result as apparently chargeable analysis. Upgraded clients sign `contract=stock-analysis-data-v1` in the request path. Locked retains membership and checks before reads/charges; partial historical Source failures do not consume credits.

## Acceptance

Focused Source acceptance: 39 pass / 0 fail. Includes 1802/2330/2383/1303, Source GET/POST/summary responses, exact official 10/20 root, 10/19 + 10/20 OHLCV mapping, original MA/KD/MACD/week/month/CDP calculations, old-code failure reproduction, retained-history/no-charge conditions, core corruption rejection, summary-only quote and rolling compatibility. Before 10/19, the test uses explicitly synthetic boundary history; it is not formal historical data or proof of deployed completeness.

The canonical fixture replays the original deployed row schema without the later optional officialReference extension. It reproduces the existing immutable root ce5d4f04484e21a733b021e065f506efd2e701f527a7d174407a7e84f4f15f88. It never overwrites or rehashes a remote publication.

No D1 migration/write, official Writer/Cron activation, Secret rotation or membership change. Latest-day engine and TPEx availability remain independent deployment/provider gates. Runtime/browser acceptance must be reported separately from offline tests.
