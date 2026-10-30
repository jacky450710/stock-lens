# TPEx official alternative-source feasibility — documentation-only (2026-10-30)

## Scope and safety
This is a GitHub-only static research artifact. No HTTP request was executed from ChatGPT Sites or Codex, no TPEx upstream payload was downloaded in this study, and no runtime, Provider, secrets, D1, migrations, Writer, Automation or deployment were changed. It is **NOT** a verified remedy for HTTP 403 or 302 -> /errors.

## Confirmed official catalogue evidence
| Source | Content advertised | Catalogue/license | Actual download domain | Preliminary fit |
|---|---|---|---|---|
| https://data.gov.tw/dataset/11370 | Daily OTC quotes: date, symbol, name, OHLC, change, volume, amount, next-day reference | Government Open Data License v1; listed free; daily | CSV link on `www.tpex.org.tw` | Quote fields appear relevant; **NOT independent network origin** |
| https://data.gov.tw/dataset/11371 | Daily OTC closing quotes: date, symbol, name, OHLC, change, volume, amount | Government Open Data License v1; listed free; daily | CSV link on `www.tpex.org.tw` | Quote fields appear relevant; **NOT independent network origin** |
| https://www.tpex.org.tw/openapi/ | Official TPEx OpenAPI catalogue including quotes and daily close quotes | TPEx API documentation, verify applicable API terms separately | `www.tpex.org.tw` | Existing Provider already targets this host |
| https://data.gov.tw/dataset/11369 | OTC market aggregate statistics | Listed free/open | CSV source on `www.tpex.org.tw` | Not per-stock OHLCV or institutional history |
| https://data.gov.tw/dataset/11391 | OTC *index* history | Listed free/open | TPEx-hosted CSV | Does not substitute individual-stock 60-day bars |
| https://data.gov.tw/dataset/11373 | OTC PER/dividend-yield/PB | Listed free/open | TPEx-hosted source | Supplementary, not required price or institutional feed |

The two relevant government catalogue pages explicitly link to TPEx-hosted CSV resources. Hosting a *metadata page* at data.gov.tw does not imply that the data bytes are served from a different egress-safe origin. 11370/11371 are government **dataset IDs**, not proof of a current API contract or successful CSV retrieval.

## Coverage gaps
- Full-market latest OHLCV / heatmap: catalogue lists plausible columns. Full record coverage, freshness and payload contract **UNKNOWN**.
- Historical >=60 daily bars: neither latest snapshot catalogue entry establishes a date-addressable individual stock history API. Current `afterTrading/tradingStock` remains a separate unverified dependence.
- Institutional latest + 60/20/10/5/3 day history: no independent official alternative origin or complete dated contract verified.
- Corporate actions/adjusted bars, 60m and 15m intraday: no alternative coverage verified.
- Commercial reuse: dataset pages label Government Open Data License v1; verify attribution, downstream use and any separate API/network terms before production.

## Required proof before implementing a Provider
1. Confirm *resource download URL* (not catalogue page URL), source authority and whether host differs from `www.tpex.org.tw`.
2. In a permitted environment capture bounded real HTTP results (status, redirect location, content type, date, field schema, row counts, hashes), without invented identity headers or WAF bypass.
3. In an approved, D1-isolated Sites execution environment prove the exact host is reachable; GitHub/Codex success cannot establish Sites success.
4. Contract-check OHLCV/date/symbol/volume unit/change and multi-day histories; never treat next-day reference as previous close or snapshot as history.
5. Preserve existing TWSE and Locked behavior, official monotonic date/caches/error provenance; deploy only after D1 migration and recovery gate is separately resolved.

## Decision
**NO-GO** for switching the Source Provider to data.gov.tw on present evidence: 11370/11371 advertised official CSV still points back to TPEx domain, and there is no verified alternative host or Sites Runtime HTTP evidence. Keep existing PR #70 experimental transports and the isolated 403 -> official close-quotes fallback; no new production default.

Status: `SITES_RUNTIME_NOT_TESTED` / `BLOCKED_PRODUCTION_SAFETY`.
