# Premium Locked V2 — isolated Supabase PostgreSQL integration

This branch starts at release candidate `297613cb2b4ae3d8487360337439d24f23bc53bc`; no production Site or D1 has been changed.

## Provisioned isolated infrastructure (2026-10-20 Asia/Taipei)
- Organization: `eikuqelrzvfmlzaygeji`
- New project **stock-lens-premium-locked-v2**: `hjlsuzqnomxfqpskposg`, Singapore `ap-southeast-1`, healthy.
- Separate preexisting project `bgbafoduqrbraehzzixf`: DO NOT TOUCH.
- Supabase project creation quote: **USD 0/month** at creation time; usage/plan changes may cost extra.
- Migration `20261019175320_locked_v2_membership_initial_schema` applied only to new project.
- Nine EMPTY membership tables in schema `locked_v2`: `members`, `email_accounts`, `email_sessions`, `email_verifications`, `member_analyses`, `analysis_history`, `membership_periods`, `member_actions`, `admin_actions`.
- All membership IDs are text to match existing UUID string contract; all time fields are BIGINT epoch milliseconds matching existing code; charged/suspended/verified use integer 0/1. `member_analyses` retains unique (member_id,stock_id,trade_date).
- Explicit REVOKE on schema and tables from PUBLIC, anon and authenticated. Read-only permission query currently shows no schema USAGE or members SELECT/INSERT for anon/authenticated/service_role.
- IMPORTANT: Supabase advisory warns RLS is disabled for all nine tables (critical). Although direct anon/authenticated access is currently revoked and isolated schema is not API-exposed, RLS policy hardening still requires separate review. Do not expose schema to REST or grant permissions before that decision.
- No member rows, password hashes, sessions, credits, migration from V1, or secrets copied; no Site deployment.

## Remaining implementation — required before release
1. Design a server-only database gateway for Cloudflare Workers / ChatGPT Sites. Prefer appropriately authenticated HTTPS RPC/Edge Function over exposing a Postgres connection string to the browser. Verify Sites Worker-to-Supabase connectivity before production integration.
2. Port the exact membership contract in `lib/membership.ts` and admin/member API callers to PostgreSQL, including its batch/transaction atomicity, password PBKDF2, seven-day cookie sessions, credit accounting and admin audit. Do not mechanically translate D1 `db().prepare` or assume transactional equivalence.
3. Use one server identity and least-privilege access; do not use Supabase anon key for private membership rows and never put elevated keys in client JS. Explicitly decide row-level security policies before exposing any schema/API.
4. Implement PostgreSQL atomic quota consumption; original D1 implementation performs two statements in one D1 batch. Enforce idempotency for member+symbol+trade date, correct concurrent requests, final-credit races.
5. Integrate Site with NEW project only, keep Fail-Closed. Run focused isolated tests and private-site acceptance before enabling member functions. Confirm Site host's network support and Site-specific secrets.
6. Real market data Reader grants are separate; never copy/modify existing Source/Fugle secrets.
7. Keep old Locked, Unlocked, Source, Probe, original D1 and any previous Supabase projects untouched.

This document records actual infrastructure state, not a claim that app PostgreSQL adapter or deployed login has been completed.
