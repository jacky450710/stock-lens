# Intraday fallback, missing daily change, decision trend roles

Scope: Source and Locked Pages only; NAS/SQLite/Cloud Sync/R2 objects and membership/quota data unchanged.

- Yahoo rotates query1/query2 using browser User-Agent and bounded GET reads. Raw5m (or native15m fallback) is shared by15/60 views. Real complete15m candles can aggregate into60m;60m is never split into synthetic15m. Missing bars stay partial. Host failures are bounded; explicit refresh bypasses failed-host/Reader cooldown while coalescing active requests.
- Validated15/60 candles persist in a separate bounded IndexedDB store. Reopening the same series uses disk cache; failed refresh retains actual bars and reports the source error. No credentials or private analysis objects are persisted.
- Individual resolved daily quotes fill missing movement from explicit previousClose or prior raw daily history. LivePrice now consumes the calculated movement instead of discarding it when its quote.previous field is null. Current open is never used as prior close. Whole-market normalization applies the same helper; missing percentages may use two whole-market official prior-day tables, never1,945 single-stock requests. Unverifiable references remain explicit gaps.
- Decision trend title states20 days and lots; four role tabs show total/foreign/trust/dealer, signed buy/sell legend, endpoint dates and tooltips. Missing day/group values are not filled with zero.

Verification:70 Gateway/Reader security checks,14 shared model/decision/replay tests and10 Source readonly/runtime checks. Both production builds pass. Chrome fixture verifies3711 header prior600 vs open588, four trend roles, real IndexedDB survival over page reload, both intervals without a network reread, manual refresh after429 and retained chart data; zero uncaught exceptions. The sample prior600 is synthetic test evidence, not a reported real3711 prior close.

Actions audit records actual current market coverage,3711 quote and Yahoo15/60 results. External provider429 can still occur on both hosts; deployment success and isolated fallback tests must never be described as proof of real provider availability. Formal authenticated member testing requires an actual member session; no hosted account mutations are used as tests.

Final read-through corrections: normalize numeric report strings before coverage classification; a small residual set(max10) may read the same Yahoo raw daily-history source with exact TW/TWO identity, finite OHLCV and a dated prior record. It never launches a1945-stock history fanout. Cached institutional generations receive a roots-only quote-field upgrade, preserving their121 shard data and65 computed sectors. Provided official R2 reference prices reach same-date/same-close header presentation immediately; different dates do not borrow references. Automatic host cooldown expiry also clears rejected raw promises correctly.

Actual first release live evidence(2026-11-16T16:09Z,data date2026-11-16):2330 and6173 both returned HTTP200 for15m(342 bars) and60m(95 bars);3711 actual previous close598,close550,change-48,-8.02675585%. Root scan had1931 traded priced rows; two residual symbols3714/5475 prompted targeted history follow-up rather than invented values. Updated Actions artifacts record final residual counts and reasons.

Residual reference reads prefer the exact official per-stock monthly report. Yahoo fallback must match the current NAS close when that trading-day bar exists, otherwise it remains unverified. Re-normalization preserves the actual reference source URL rather than replacing its provenance with a generic label.

Quote-reference calculation version is carried by the snapshot. Existing same-generation browser caches upgrade through roots-only reads even if older cached quotes already contain a reference; institutional shards are retained.

Residual calculations are explicitly marked changeComparisonOnly. The header labels the dated historical-close comparison as distinct from official daily movement and does not infer a limit-up/down badge from it. This is material for3714: its actual prior official trade is2026-11-04, before the observed quote on2026-11-16. No missing official reference is silently reclassified as official.
