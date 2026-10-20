# Locked V2 PostgreSQL release candidate

Continues the actual remote branch head `7996082fcd123e910733864e17828c81a24ddc8a`.
Target: owner-private Probe `appgprj_6ad569d4c89c8191a573bd4568f3bcda`.
The only member database is project `hjlsuzqnomxfqpskposg`. No D1 binding or
migration is packaged. No V1/Unlocked/Source/old Supabase resource is modified.

## Implemented

Existing UI/math unchanged. `/api/member`, its candidate alias, stock entitlement,
analysis completion and UUID Admin all use the same PostgreSQL gateway, with no
membership fallback to D1. Missing/invalid configuration fails closed. Market
APIs remain off until an exact new Source client grant is separately authorized.

Gateway performs password verification internally (PBKDF2 compatible with existing
accounts); hashes never leave the Gateway for the Site or browser. Site HMAC binds
exact client ID, timestamp, nonce and body. Persistent Nonce claims prevent replay;
email login/registration limits survive Worker restarts. Session identity is always
resolved from a hashed token by the database. Cookies are HttpOnly/Secure/Strict.
Gateway operations require fresh signed server requests; platform JWT verification
is intentionally disabled because these requests use explicit HMAC authentication.
The platform's service-role key stays inside the Edge Function runtime. There is
no arbitrary SQL, table, member-ID or admin-role operation from the browser.

The new RPC is SECURITY DEFINER solely to bridge the unexposed private schema:
fixed search_path, service_role-only EXECUTE, explicit service-role claim check,
exact Site allowlist, session-derived identity and per-operation authorization.
Private tables use RLS and have no public/anon/authenticated/service_role table
privileges. Ordinary members cannot call Admin. Admin provisioning requires a
password/session-verified account matching a UUID in protected Gateway settings.
All quota/usage writes reuse the existing row-locking atomic record_analysis function.
Email verification is explicitly disabled pending mail configuration.

## Tests already completed

`node --test tests/locked-v2-postgres-integration.test.mjs`: three concentrated
integration tests PASS (synthetic accounts, in-memory PGlite PostgreSQL).
They cover registration/login/logout/expiry, five credits, stock/day deduplication,
queued parallel submissions/credit exhaustion, nonce replay/Audience/signature,
forged session, ordinary-member Admin rejection, configured UUID provisioning,
Admin idempotency, same-origin enforcement and missing-config zero upstream calls.
The test invokes actual Site handlers and actual Gateway with a local SQL RPC.
PGlite serializes its query queue: this is NOT a multi-connection hosted concurrency
acceptance claim. Existing SQL member-row locks and unique constraints are preserved.
No new UI regression suite was run. Build PASS, diff --check PASS.
Typecheck: baseline151/current141 diagnostics; no new code defects. One preexisting
missing D1Database diagnostic changes TS2304 to TS2552 with a spelling suggestion.
Edge code is independently bundled/tested, excluded from the Next/Worker TS project.

## Actual remote results (2026-10-20 Asia/Taipei)

Gateway Edge Function v2 successfully deployed, ID
`0a3e7dc6-8ffc-4c41-b615-d18cdaf54de6`, verify_jwt=false with mandatory HMAC.
The original v1 was fail-closed; v2 likewise refuses operation without the new
shared secret and the private service RPC. No secrets were read or copied.

The reviewed SQL migration tool failed with `Invalid or expired requestState`.
A transactional SQL attempt returned the same platform error. Readback confirmed
`public.locked_v2_gateway` and `locked_v2.gateway_rate_limits` are absent; remote
migration history remains the existing six entries. No success is claimed.
No DROP/TRUNCATE or unconditional member UPDATE is present. The only DELETE in
the new SQL is inside the Gateway function, bounded to100 expired nonce records.
The new member updates all select authenticated/target member IDs.

Probe remains private v3. Runtime revision0, no entries at the last read.
No Site version saved/deployed, no synthetic hosted member created, no real
market request or schedule operation performed. Existing member table privileges
remain denied to anon/authenticated. New RLS hardening is prepared, not applied.
Supabase security advisors returned no lints before the proposed migration.

## Resume without rebuilding

1. Restore the Supabase mutation tool's valid requestState, then apply ONLY
   `supabase/migrations/20261020001521_locked_v2_gateway_service.sql` to the NEW
   project. Recheck RPC, RLS and function ACL. Do not run all old migrations/db push:
   the202609 files are unrelated legacy schema and not this membership deployment.
2. If the connector remains broken, the owner can run that exact reviewed file in
   https://supabase.com/dashboard/project/hjlsuzqnomxfqpskposg/sql/new . Preserve
   migration provenance; manual SQL does not automatically record CLI history.
3. Owner sets the same newly generated>=32-character LOCKED_V2_GATEWAY_SECRET
   in Supabase Edge Function Secrets and Probe Site Secrets, never in chat/Git.
   Supabase's connector has no secrets setter; executor has no Supabase management
   credential. Existing platform service-role secret is never extracted/copied.
4. Apply only non-secret Site settings from candidate/runtime-settings.example.json
   (marketReads=0). Verify both secret configurations without reading values.
5. Save/deploy exact committed artifact via native owner-private Sites operations.
   Register a synthetic test member through the private URL. Set its verified UUID
   as MEMBERSHIP_ADMIN_MEMBER_ID in Gateway settings for Admin acceptance. Confirm
   hosted sessions/quota/expiry/replay and ordinary-member denial before claiming pass.
6. Real market enablement is independent: exact new Source grant/new credentials
   and trusted Reader acceptance; no production token copying or Source modification.

Never solve the missing SQL/secret by publishing an unlocked or synthetic-member
substitute. The next release's storage backend is PostgreSQL, not an unverified D1.
