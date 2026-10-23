# Sites direct official analysis enrichment

Architecture stays official HTTPS → Source Sites → validation / bounded public memory cache → existing HMAC Reader → both products. No new service, database, token, migration or write permission.

- TPEx quotes use the official `tpex_mainboard_quotes` feed, verified in an official public HTTP response with dated OHLC, traded **shares** and TWD turnover. A successful public inspection is not proof that Sites can reach it; inspect deployed logs separately. The old daily-close and institutional endpoints' `/errors` redirects are never followed or accepted as data.
- TWSE dated valuation uses `BWIBBU_d`, preserving official date, ratios and reported financial year/quarter. No EPS or book value is inferred from price ratios.
- Official latest monthly revenue plus MOPS monthly archive: four reports maximum per read, two concurrent, time/body limits; shared verified month cache allows successive normal reads to fill up to 24 months. Missing months stay explicit. No zero filling, and the latest report supersedes a cached archive for corrections. Monetary units are NT$ thousands converted to TWD once. Dataset as-of date is not a company announcement date.
- Latest industry EPS report stays **fiscal YTD**. Q2–Q4 are never labeled standalone-quarter or TTM; actual company filing dates and four comparable quarters remain required. No change to existing verified EPS behavior.
- Institutional history joins retained verified days and bounded official dated T86 GETs (four dates maximum per read, two concurrent), with per-symbol memory accumulation. Available 3/5/10/20/30/60-session windows stay partial until official calendar coverage is proven. Buy, sell and net use shares; no branch/main-force interpretation.
- ETF current full-report reads reuse the existing issuer contracts and validators with `readOnly:true`, disabling evidence INSERTs, discovery asset capture, redirect-cookie retry, and historical/download fallback. One selected fund per read. Current holdings may be displayed independently; no buy/sell or resonance claims without verified comparable reports and corporate actions.
- No new intraday request, credential or switch: existing `publishedIntraday` remains fail-closed. Fugle official historical candles supports timeframe60 and minute history from 2023-05-23; basic membership advertises historical requests60/min. Actual server key entitlement, permitted product redistribution and deployment gate must be confirmed before enabling; personal-access pricing is not a redistribution license.

Source/Locked share presentation, indicator and quota guard changes. A failed enrichment read does not make a chargeable analysis. Both sites keep the current membership and HMAC implementations. No formal D1 persistence or restored Cron is claimed.

## Verification boundaries

Saved official 2026-10-22 BWIBBU rows and T86/price payloads are real-source regression inputs. Fiscal/revenue shape tests and issuer transport tests use explicitly synthetic schema fixtures, not evidence of live retrieval. Native Sites logs and actual browser/API results must be reported separately. Existing legacy ETF test writes are blocked by the current Source diagnostic boundary; that is not a reason to enable Writer in tests or deployment.

Official references:
- https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes
- https://www.twse.com.tw/rwd/zh/afterTrading/BWIBBU_d?selectType=ALL&response=json
- https://openapi.twse.com.tw/v1/opendata/t187ap05_L
- https://openapi.twse.com.tw/v1/opendata/t187ap14_L
- https://developer.fugle.tw/docs/data/http-api/historical/candles/
- https://developer.fugle.tw/docs/pricing/
