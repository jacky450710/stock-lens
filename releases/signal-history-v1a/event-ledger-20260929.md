# Signal History V1A Event Ledger

Existing Site source commit: ab5c97b25ac3e081ed6b386727d7ed54c1a89446 (Unlocked version 70). Apply the accompanying patch to that Site source. This GitHub checkpoint branch has an older application shell, so the production delta is preserved as a release patch without replacing unrelated code.

Source of truth: readSnapshot('anomaly-intelligence:phase10b-ranking-full:v1'). Per-date D1 snapshot key: signal-history:event-ledger:v1a:2026-09-29. The reader copies event fields from the full snapshot and refuses date mismatch or duplicate keys. Future new-day capture runs only after the full snapshot writer succeeds. Same-day capture reads the existing ledger and adds zero records. No ranking calculation, UI Top 30 source, or historical backfill is used.

Production validation, 2026-09-29: source BUY 854 / SELL 983. Ledger BUY 854 / SELL 983 / total 1837 / unique 1837 / duplicates 0. The first capture added 1837; the second added 0 and retained the original capturedAt. Three BUY and three SELL samples all matched original full snapshot fields. Targeted tests: 7/7 PASS. One build and one existing Unlocked Site deployment. Trial shell remained published and returned HTTP 200, without a new Trial deployment.

No Signal History performance calculations or UI were introduced.
