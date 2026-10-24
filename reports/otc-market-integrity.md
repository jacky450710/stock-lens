# Full OTC market integrity

Scope is the entire OTC market, not four symbols. Product stock routing is generic. The four-symbol allowlist belongs only to a bounded provider capability probe; it is not the product quote lookup.

A shared market adapter now classifies each ordinary-stock record as verified quote, unpriced no-trade/suspension, invalid fields/units or catalogue mismatch. A malformed record does not erase valid peers; rejected rows are counted, never priced or silently presented as complete. Duplicate symbols and mixed/invalid dates still reject the entire publication. No close-minus-unverified-change reference is used. All original official endpoints remain; TWSE and institutional validation are independent.

The adapter is used by Source officialOnline, so Source quotes, heatmap and institutional-flow price joins, and Locked's signed Reader, use the same verified market rows. Stock-specific history and institutional data still require their own official sources. A price feed is not institutional data or historical OHLCV.

The controlled catalogue contains 890 four-digit non-ETF OTC candidates. It is NOT proven to be the active official universe on the requested day. Coverage reports distinguish catalogue count, received ordinary records, verified quotes/changes, missing references, nontrading records, rejected reasons and unmapped listings. Failed upstream reads leave the actual universe, failed-stock count and success rate unknown, not 890 invented failed requests. No full-market success is declared.

Production evidence on 2026-10-24:
- TPEx market quote and daily-close JSON paths: HTTP 302 to same-host /errors.
- 6173 actual stock/quote routes: Source HTTP 503 with the official upstream 302 preserved; monthly HTTP 302; native cache NATIVE_PUBLICATION_INVALID.
- Fugle OTC Snapshot: HTTP 403.
- Fugle 6173 quote: HTTP 200, provider date 2026-10-22. Does not prove all-stock permission.
- Fugle 6173 historical candles: HTTP 200 but FUGLE_INSUFFICIENT_DATA. Does not establish usable complete history.
- Website display/redistribution permission unconfirmed; product Fugle display remains disabled. No individual market-wide sweep.

Verification: 24 targeted Source checks including an explicitly synthetic all-890-symbol contract, suspension/unpriced/malformed rows, date mixing/duplicates, and captured original official samples. The synthetic universe test is NOT live market evidence. 10 existing Locked boundary checks passed. Both builds pass; no new TypeScript diagnostics after normalizing baseline missing-D1-type suggestion text.

Actual full-market recovery remains blocked by upstream access/authorization. No new current official OTC market publication or per-function live success rate is claimed. No Secret, database, member, Writer, Cron, access policy or architecture change.
