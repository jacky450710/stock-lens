# Phase 3 — local single-ledger membership authority prototype

**Not deployed. Not wired into app routes, UI, Worker or hosting manifest.**
Only synthetic members, in-memory SQLite and an injected in-process transport are
used. `localUrl()` deliberately rejects real domains: both ends must be HTTPS
`.invalid` origins. Enabled is opt-in, mode must be exactly `locked`, and the BFF
checks the existing source-controlled `premium-locked` identity. There is no
listener, default fetch client, remote D1 adapter, migration, Secret reader or
production configuration in this directory.

## Implemented flow

Browser → same-origin BFF → signed Request/Response transport → authority → one
membership engine/ledger. Test client A and client B independently re-login with
entered credentials and see the SAME member UUID, credits and history. An old
Site cookie is never consumed or copied. There is no second members/quota table.

- `protocol.ts`: exact payload allowlist, deterministic serialization, bounded
  bodies, SHA-256 body digest, HMAC-SHA256 request/response signatures, constant-time
  signature comparison, 30-second request validity and 256-bit random nonce.
  Signature binds protocol/direction, method/path, client, key ID, audience, time,
  nonce, operation UUID and body digest. Responses also bind status and request.
- `bff.ts`: GET issues only a CSRF bootstrap cookie/token; POST requires exact
  Origin, JSON, double-submit CSRF, operation UUID, and same-origin Fetch Metadata
  when supplied. No CORS headers. Session cookies are `__Host-`, HttpOnly, Secure,
  SameSite=Strict, Path=/, no Domain. The NEW opaque token is delivered only in
  Set-Cookie, never response JSON. All private results use no-store. One bounded
  request only; timeout covers transport and response-body validation, aborts the
  local transport and never retries or falls back to Unlocked.
- `authority.ts`: exact registered client/key/audience/scope; no trusted user ID,
  email-role claim or admin header from the browser. Subject comes only from the
  authority's client-bound session + current member row. A UUID-configured,
  password-authenticated account uses original Admin provisioning. Optional
  `admin.members` only demonstrates read-only Admin authorization; it does not
  list other accounts or implement Admin writes. `history` returns only that
  session subject's bounded existing history.
- `legacy-adapter.ts`: existing passwordHash/readMember provide a read-only
  credential/status preflight. Only then is the unchanged original login called
  for its intended login/audit writes and UUID provisioning. This deliberately
  hashes twice in the local prototype to avoid changing the original engine and
  to ensure suspended/expired/incorrect-password refusals attempt no writes.
- `sqlite-store.ts`: local-only nonce/session/receipt metadata, bounded queue and
  retained-row capacities. Separate newly minted session hashes; original
  email_sessions and password data are not copied. Nonces persist in SQLite,
  including across authority factory instances. Local transactions serialize
  against the SAME SQLite handle; receipts/nonces and legacy quota batch share
  one transaction through the test adapter's SAVEPOINTs.
- `test-entry.ts`: local library exports used by tests, not a server entrypoint.
- `tsconfig.json`: strict isolated typecheck, independent of root baseline errors.

## Idempotency and failure semantics

Login/logout/consume require a stable operation UUID. The browser must keep that
UUID while explicitly resending an uncertain operation; every transport request
gets a NEW nonce/signature. Reusing a nonce is denied. Reusing an operation with a
different exact packet is a conflict. Receipts expire after five minutes and bind
client + operation + keyed request fingerprint. Receipt bodies use AES-256-GCM
with client/operation as authenticated data and a separate injected encryption
key. No plaintext password, bearer token or password-verifier fingerprint is
persisted in a receipt. New session hashes expire after 30 minutes.

Responses lost after commit can be retried without a second Session or analysis
charge. Logout replay only acknowledges that exact prior revocation, returning
no principal or entitlement. Authenticated retries re-check current member state;
cached login cannot resurrect a revoked/expired session. Same-stock/day quota
uniqueness remains the ORIGINAL member_analyses rule, even after receipt expiry.
A new operation may create the original engine's additional uncharged history
record for an already analyzed day; this does not consume another credit.

A timeout/network failure before processing has no DB writes. A lost response
AFTER commit has an uncertain outcome until the same operation is retried.
Never report that every timeout guarantees zero writes. Fault injection after a
ledger mutation but before receipt persistence rolls back ALL local persisted
state; SQLite total_changes still counts rolled-back attempts. Invalid settings,
CSRF, signatures, nonce replay, session, role and quota denials are separately
asserted to have zero writes/zero unintended upstream work.

Only explicit prototype operations exist: login, logout, me, authorize, consume,
history, admin.members. Signup/email delivery/password reset/member management
stay in the untouched existing app; they are not newly exposed here. Prototype
consume demonstrates ledger behavior, NOT proof that a real market analysis
finished. Future production integration must call it from the trusted server's
validated analysis completion path and use the server-resolved trading date,
not authorize a browser-supplied date as market truth.

## Running locally

Using existing root dependencies, no new packages:

```sh
node --test tests/membership-authority-phase3.test.mjs
node node_modules/typescript/bin/tsc -p prototypes/membership-authority/tsconfig.json
```

Keys are generated in memory by the tests, never saved or logged. Transport never
uses global fetch. No service is bound to a port. The test runtime applies only
existing SQL files to Node SQLite `:memory:`. Three prototype metadata tables are
created ONLY in that test connection, not in the repository migration directory.

## Production gates deliberately unimplemented

- Sites access/deployment permission, existing DB identity and restore evidence.
- A remote D1 store. Node `BEGIN IMMEDIATE` + async JS + SAVEPOINT is NOT an
  interchangeable Cloudflare D1 transaction. A production design needs a reviewed
  D1 atomic SQL batch/receipt claim, durable nonce uniqueness and failure fencing,
  tested across actual Worker invocations; do not deploy this SQLite adapter.
- Approved additive metadata schema/storage and encryption-key retention/rotation
  strategy. Its receipt commit must be atomic with the original ledger. Separate
  unrelated receipt DB + best-effort writes is not acceptable.
- Moving ALL protected app/API admission to verified central sessions. Current
  existing API guards intentionally still use the original local session. Do not
  glue this BFF cookie onto production routes or mint fake old-style sessions.
- Independent membership client keys/audience/grants, trusted origin binding,
  TLS/runtime reachability, production login/abuse throttling and failure budgets.
  Current queue caps are resource bounds, not a full login-brute-force defense.
- Original Site publishing must be authorized even for adding an RPC; scheme B
  does not bypass Unauthorized or automatically grant access to its D1.

No Premium market Source dispatch/sync credential is used for membership. Existing
market services, member pages and schema remain untouched. This prototype is not
full production SSO, not a public membership API, and not formal D1 acceptance.
