# Intraday fallback, missing daily change, decision trend roles

Scope: Source and Locked Pages only; NAS/SQLite/Cloud Sync/R2 objects and membership/quota data unchanged.

- Yahoo rotates query1/query2 using browser User-Agent and bounded GET reads. Raw5m (or native15m fallback) is shared by15/60 views. Real complete15m candles can aggregate into60m;60m is never split into synthetic15m. Missing bars stay partial. Host failures are bounded; explicit refresh bypasses failed-host/Reader cooldown while coalescing active requests.
- Validated15/60 candles persist in a separate bounded IndexedDB store. Reopening the same series uses disk cache; failed refresh retains actual bars and reports the source error. No credentials or private analysis objects are persisted.
- Individual resolved daily quotes fill missing movement from explicit previousClose or prior raw daily history. LivePrice now consumes the calculated movement instead of discarding it when its quote.previous field is null. Current open is never used as prior close. Whole-market normalization applies the same helper; missing percentages may use two whole-market official prior-day tables, never1,945 single-stock requests. Unverifiable references remain explicit gaps.
- Decision trend title states20 days and lots; four role tabs show total/foreign/trust/dealer, signed buy/sell legend, endpoint dates and tooltips. Missing day/group values are not filled with zero.

Verification:65 Gateway/Reader security checks,11 shared model/decision/replay tests and10 Source readonly/runtime checks. Both production builds pass. Chrome fixture verifies3711 header prior600 vs open588, four trend roles, real IndexedDB survival over page reload, both intervals without a network reread, manual refresh after429 and retained chart data; zero uncaught exceptions. The sample prior600 is synthetic test evidence, not a reported real3711 prior close.

Actions audit records actual current market coverage,3711 quote and Yahoo15/60 results. External provider429 can still occur on both hosts; deployment success and isolated fallback tests must never be described as proof of real provider availability. Formal authenticated member testing requires an actual member session; no hosted account mutations are used as tests.
