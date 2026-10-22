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

## 2026-10-22 follow-up: actual 8046 failure

At 13:19:29 UTC the deployed Source logged `stock_product_rejected`, symbol 8046, `MARKET_READER_SNAPSHOT_MISSING`, HTTP 503. The quote route returned 200. This establishes the specific runtime failure, unlike the earlier undated-reference reproduction. Neither `stock:8046` nor the permitted detail-history fallback supplied a usable series.

The new fallback uses the existing official monthly normalizer, only when both stores have no history, for a TWSE symbol in the authenticated remote publication. It requests at most four months, two at a time, with 3.5-second request deadlines, bounded JSON bodies, short failure cooldown and in-memory request coalescing. It validates response stock identity/month, row accounting and every OHLCV, requires at least 60 real bars, and matches the final bar against the verified Remote quote before returning. It is response-only: no D1 write, Writer, background task, new credential, adjusted-price derivation or intraday data. Later monthly rows are excluded beyond the authorized publication date; they do not silently advance the pinned market feed.

Four actual TWSE STOCK_DAY responses for 8046 (July–October) were retrieved with HTTP 200 and saved with SHA-256 provenance. October contains October 22, proving official publication for this stock; the current feed remains October 20 until the remote engine and latest publication mode are safely enabled. The focused regression demonstrates complete 8046 raw-history/indicator analysis through the authorized October 20 with no synthetic bars. This is not a claim of production-browser success or daily engine activation.

The TPEx government catalogue still links dataset 11370 to the existing DAILY_CLOSE_quotes CSV and dataset 11371 to otc_quotes_no1430. A web retrieval reached a CSV content-type for the former while TPEx documents/other resource accesses were blocked. No complete official TPEx response body, date and row validation was obtained. Therefore neither URL casing speculation nor missing data is treated as a successful TPEx repair. The cloud execution environment currently has no Cloudflare credential, and network policy does not grant Cloudflare API or TPEx access. No credential is requested in chat and no Windows repeat procedure is introduced.
