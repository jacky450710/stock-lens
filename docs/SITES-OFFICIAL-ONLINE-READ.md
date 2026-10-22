# Source Sites official online read-through

Source v39 → next release, Locked v15 → paired release. Existing Sites/D1 only; no new service, database, Secret, migration or schedule.

- Latest TWSE MI_INDEX and T86 requests omit fixed dates. TPEx reuses the project's original official daily close / institutional OpenAPI URLs. Actual returned publication dates are validated against Taipei completion ceiling. Failures remain per market/dataset.
- The same Source function serves browser product GETs and authenticated Locked HMAC reads. No Remote Worker dispatch; runtime facade withholds rollout MARKET_REMOTE_* configuration, retaining stored settings for rollback only.
- Reads are independent of the disabled native Writer and its recovery gate. No DB mutations, membership queries or detached jobs. Legacy Writer/Admin/scheduled handlers remain closed.
- 4.5s per official HTTP/body request, <=2MB JSON, <=3000 rows; invalid schema/OHLCV/units/date rejects a candidate. Unpriced/out-of-scope securities are explicitly counted and marked partial. Latest quote, stored history and institutional data retain separate dates.
- One in-flight task per dataset/isolate, bounded four active datasets; 120s verified cache, 30s minimum force interval, 60s failure cooldown. Optional native edge Cache API shares validated public-market data; no D1 write fallback. Cold simultaneous isolates can still duplicate one fetch; cross-isolate atomic single-flight is not claimed without an authorized durable lock. Cache hits never report network success.
- TWSE prior close comes only from the actual preceding weekday's official response, checked against the current official change to avoid guessing corporate-action references. Unverified references remain null/neutral, never0%.
- Stock monthly official rows may extend raw daily responses in memory; crossing month boundaries reuses the existing bounded four-month official history Reader, preserving older verified bars and refusing uncovered gaps, matching latest OHLCV and recomputing existing analyze(). No adjusted/intraday generation. Missing prior months, malformed rows, suspension ambiguity or insufficient history stay explicit/non-chargeable; D1 history remains unchanged.
- Rankings can use the current official institutional day, with prices joined on the exact same date. One current day does not create past streaks/anomalies/ETF history.
- Browser force asks read-status revalidation and signed Locked refresh propagates an exact `refresh=1` parameter. No browser Writer/HMAC/database credentials.

## Verification boundaries

Saved genuine official 10/22 payloads and four actual STOCK_DAY responses verify conversion/history joining. Mocked429/redirect/malformed cases are labeled tests, not live provider success. Sites production logs must independently prove upstream HTTP/dates, and real member/browser flows must be checked. Builds and SQLite tests do not establish hosted1102 resolution.

Formal D1 Writer remains disabled until consistent Source backup/isolated restore and controlled write/resource acceptance. This read-only release requires neither a fake recovery receipt nor a new task signer. Rollback uses the preceding saved Site version; no settings/data were changed.
