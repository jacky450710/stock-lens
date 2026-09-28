# Full Ranking Snapshot V1 checkpoint

Site source parent: 81aace38e154ee80cf24ccde408d1b898d7a1abf.
GitHub branch is an older shell than live Sites source. Apply the adjacent reader patch only to the matching Site parent; do not overwrite GitHub main or its other continuation branches.

At the existing Phase 10B calculation boundary, before the existing Top 30 projection, validate and persist that same full sorted BUY and SELL result to exact D1 key anomaly-intelligence:phase10b-ranking-full:v1 using writeSnapshot and its chunk infrastructure. readFullRankingSnapshotV1 reads only this key plus institutional/price snapshot dates, never recalculates ranking. Ranking position and source version are added to the stored records. Existing UI Top 30 key anomaly-intelligence:phase10b-ranking-ui:v1 and public API response retain their current behavior.

Targeted tests: 7/7 PASS. Existing Phase 10B calculation is used to generate a 759 BUY / 1031 SELL fixture cohort with 3293 BUY and 4771 SELL controls; tests exercise actual server-snapshot chunk writer/read SQL via in-memory SQLite-backed D1 adapter and the actual reader insertion point. Dates, duplicate keys, missing values and stale rows fail closed. Those controls are fixture tests and do not represent a historical 2026-09-24 ledger capture.

No build or deployment in this turn. Production D1 contains no new full ranking snapshot from this code. When this source is eventually released, the existing UI cache for 2026-09-24 will be reused without retroactive recomputation; the first full snapshot will be generated with the next valid data-date change. Signal Event Ledger has not been implemented.
