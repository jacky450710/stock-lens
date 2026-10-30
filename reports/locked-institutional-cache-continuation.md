# Locked foreground institutional continuation

Base8c29f0e0e6ef6159392a2f6bffe3a371f8768aae. Only shared history client changes: when a valid15minute in-memory checkpoint has missing dates, first request selects one actual missing date. Source still validates current official anchor/calendar and every row. Complete checkpoints still recheck the latest page. Max20pages and one attempt/date/run remain.

No direct external provider, cache/database, HMAC, membership, Secret or quota change. Source counterpart provides best-effort verified progress CacheAPI and bounded single-uncached-date budget. Locked continues through existing Source HMAC Reader, including signed dates query. No claim of durable history, background update or recovered official missing dates.

Source suite208/208 includes exact shared-client parity and actual Locked reader integration. Both builds PASS. All offline; no deployed browser/Sites Runtime proof. Formal Locked remainsv32 per metadata. No merge, Save/Deploy, formal D1/configuration or Writer/Automation change.

Rollback: revert this candidate. Evidence: Source reports/institutional-cache-continuation.md and institutional-cache-continuation-validation.json.
SITES_RUNTIME_NOT_TESTED / BLOCKED_PRODUCTION_SAFETY.
