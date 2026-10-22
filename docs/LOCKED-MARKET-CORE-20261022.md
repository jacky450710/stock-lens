# Locked Source read budget — 2026-10-22

Locked retains the Source HMAC BFF, Supabase membership and atomic quota implementation. It does not acquire the remote market Reader key or calculate an independent market feed.

A cold dynamic Source read may need two immutable publications (2-second discovery plus 4-second page budgets each) and signed history (2 seconds). The former 6-second Locked timeout could terminate a correctly bounded Source operation. The BFF now permits one 16-second request, with unchanged no-retry, signature, exact Site/origin, replay, cooldown, byte limit and failure-before-charge checks.

The new test replays the retained real TWSE 10/20 payload (SHA-256 959b02b6d28ffc52b9880db20d2df822df7d74ec60820ecf8f54813862e8107f), signs a Source quote and verifies Locked returns identical values with one bounded request and no local D1. It is offline evidence, not new remote acceptance.

Reader tests: 5 pass. PostgreSQL integration: 4 pass, including authentication/Origin/HMAC/replay, real isolated PostgreSQL quota atomicity, no charge on failed sources and same-day deduplication. The old SQLite-only `locked-fail-closed.test.mjs` fails identically at baseline because the current PostgreSQL membership module no longer exports `createAccount`; the current PostgreSQL tests cover these security cases. Production build passes. No environment, sharing, Secret, formal database, Writer or Cron changed.
