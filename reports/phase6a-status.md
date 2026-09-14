# Phase 6A checkpoint — 2026-09-14

Base: deployed main V35 / 29a0565; checkpoint-phase6a-v35.

Completed: AnomalyRanking directly reads Phase 5 GET /api/institutional-anomaly; only total/trust and buy/sell. No history fetch or engine calculation in this list. Signed shares, Z and score displayed from snapshot. Strict date/institution/direction filters; conflicting duplicate keys fail closed. anomalyScore DESC, absolute Z and participation tie breakers. Memory cache 60s, in-flight deduplication, cached result during revalidation, explicit error/retry. Other feature code unchanged.

Tests: 8/8 PASS. Saved real snapshots for 4104/2308/2330/2344/TPEx 6488; BUY/SELL intersection 0. Historical 4104 2026-09-10 total +339489 shares enters BUY only. Four category/direction sort combinations tested with test-only fixtures, never UI data.

Live API: HTTP 200, 16.241280s; institutional date 2026-09-14; 15 stored snapshots, 2 latest-date eligible TWSE, 0 latest-date TPEx. Four filtered lists empty, intersection 0. Selector projection 0.17ms, not browser timing. Four live directional examples UNVERIFIED; no fabricated rows. Slow API remains a limitation.

Build PASS. Typecheck FAILED: same 10 baseline errors in Cloudflare/D1/Fetcher types, live-price nullable diff, server-snapshot implicit any; no modified-file errors. Existing main and Trial root HTTP smoke checks both 200. iPhone/client interactions, Trial login/quota and Kline/Heatmap interactions UNVERIFIED; no full regression per scope.

NOT PUBLISHED to conserve requested quota. Existing Sites/URLs unchanged. Remaining: browser smoke, live directional examples when available, snapshot latency investigation and deployment. No Phase 6B work.
