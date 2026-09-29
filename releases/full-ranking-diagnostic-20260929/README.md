# Full Ranking Snapshot V1 production readback

Site source commit: deb06600c93c32f59ebbc174f5eac249685ae824 (existing Unlocked Site, version 69).

Apply the accompanying patch to that Site source. This GitHub checkpoint branch contains an older application shell; the release patch preserves it without overwriting unrelated production code.

The existing /api/institutional-anomaly?diagnostic=full-ranking-v1 calls readSnapshot on anomaly-intelligence:phase10b-ranking-full:v1 and returns a bounded summary. It does not invoke Phase 10 ranking calculation or write D1.

Production GET on 2026-09-29 returned HTTP 200: 97 chunks; BUY 854 / 854 unique; SELL 983 / 983 unique; duplicates 0; isTop30Truncated false; all six sampled price and institutional dates 2026-09-29; sourceVersion phase10b-ranking-v1. Targeted tests: 5/5 PASS. One build and one Unlocked Site deployment succeeded. Trial shell was not republished; it uses the shared Unlocked core.

Signal History V1A is READY. No ledger was created.
