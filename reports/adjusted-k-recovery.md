# Adjusted K recovery — 2026-10-25

Baseline Source 398d1aac36433d78e3f3fbc257d69bec40a70f08 / Locked ec387a036e2ef5bdf0c6b8eb9d731c08dbe1e2e2. No new adjustment data provider, Writer, migration, Secret, membership or HMAC change.

## Reproduced faults

1. `detailSnapshot` required an adjusted row for EVERY raw date. Official raw read-through extends past the saved adjusted basis, so even an independently valid old adjusted period was discarded. Reproduction uses actual detailSnapshot with isolated synthetic SQLite: five valid published adjusted rows plus eight raw dates used to return null. It now returns only the five-date period, partial, without computing any new factor.
2. The client appended an unadjusted provisional bar to adjusted history. Removed this basis mixing. Raw live bars remain raw-only.
3. Resolver could validate a candidate with missing raw references (global validator's intentionally partial result), or leak one candidate's revision into a different candidate. It now checks each candidate's own revision and exact raw-date window, then chooses the newest valid period. Empty/missing adjustment has explicit DATA_UNAVAILABLE, not an implied background build or raw fallback. Client history fetch has a 15s deadline.
4. `resolvedAdjustedData` existed internally but was not exposed on resolved model, preventing the chart's adjusted-gap proof gate from receiving it. It is now exposed, and adjusted gaps use their own period-end price rather than a newer raw quote.

## Shared strict period contract

`adjusted-window.ts` validates nonempty ordered unique contiguous raw-date subset, exact symbol/market, exact volume, consistent revision, finite positive factors, OHLC-to-raw factor mapping, and unmodified factor=1 last anchor. It delegates existing OHLC/revision checks to validateDataset; no validation is disabled. No factor is derived. The period need not have 60 bars to be valid. Missing earlier/later periods remain partial; missing internal dates and incompatible price basis reject. Source persisted read, resolver, signed Reader assertion and chart selection share this contract. No raw-as-adjusted fallback. UI lists valid start/end/count.

Changed: lib/adjusted-window.ts, v2-data.ts (targeted same patch in Locked; existing branch-specific implementation retained), stock-resolved.ts, stock-chart-state.ts, reader-history-validation.ts; Source market-reader-source.ts history status/completeness; stock-home.tsx; candle-chart.tsx adjusted gap price context; tests/adjusted-window.test.mjs. Mobile pointer/viewport/CSS, MA formulas, gap math and raw volume unchanged.

## Real data evidence and limits

Supported Sites D1 read-only overview identified DB / adjusted_price_history. One bounded 25-row page contained saved 1303 rows, beginning 2025-09-08, factor 0.9951951951951952, nonempty corporate_action_revision, source `raw OHLC + corporate actions`. More rows exist. This proves saved adjusted records exist; it does NOT prove full raw pairing, the complete date range, latest official company-action provenance or all requested stock outcomes. No member/session table read and no DB write.

Existing generation code uses documented-in-code FinMind event references plus Yahoo event coverage and stores a revision; this task does not call those services or regenerate history. Stored source labels alone are not fresh official action verification. 2330, recent-action sample and no-action control live end-to-end acceptance are PENDING. No recent official action case is invented. Their current adjusted-source coverage/date cannot yet be asserted from the single safe table page.

Regression fixtures explicitly synthetic, not market evidence: short/old partial period, wrong volume/factor/revision/date/order/internal gaps; actual detailSnapshot read path; daily/weekly/monthly raw-adjusted-raw selection and volume aggregation; missing adjusted returns null instead of raw. Existing captured TWSE daily-gap and mobile-gesture regression tests also run. Production build and baseline TypeScript comparison run in both repositories. Mobile Safari / actual Sites chart acceptance PENDING: supported browser unavailable. Publication success alone is not adjusted-data acceptance.

STOP after adjusted-K scope.

Final local checks: Source 37/37 and Locked 23/23 relevant tests passed; both production builds passed; normalized TypeScript baseline comparison found zero added diagnostics. Existing project errors remain. This does not constitute production stock/mobile acceptance.
