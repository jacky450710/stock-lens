# Premium Locked Phase 3 — membership reuse and launch readiness

Base `f08ae8e5b8dd3a037c5af593d83aa12575386b9c`.
Branch `feature/premium-locked-phase3-membership-authority`.
All implementation is a disconnected local prototype. No Site, formal API, D1,
Secret, member, permission or schedule mutation occurred. No UI was rebuilt.

## A. Options and recommendation

| Option | Member preservation | Changes / relative work | Recovery | Current evidence / status |
| --- | --- | --- | --- | --- |
| A. Repair original Locked, retain D1 | Same UUID/password/ledger/history and same origin; no migration or new member Session system | Lowest code/operational scope: existing safe artifact and correct mode, subject to publishing authorization | Code rollback only; preserve DB, no schema/cache operations | Best first choice; original Site-specific Unauthorized is unresolved, current runtime mode not probed |
| B. New Site + single membership authority/BFF | Can retain original ledger through RPC once its hosting/access and transactional semantics are actually validated | Medium/high: new scoped sessions, client keys, nonce/receipts, all protected API admission, D1 atomic adapter and operational protections | Disable new entry/client, return users to old origin; one ledger avoids reconciliation; no cookie copying | Working local prototype, NOT production-ready; also needs authorized modification/deploy of the original authority host |
| C. Migrate | Possible only with a complete coherent member/credential/history/audit export + restore and cutover proof | Highest: backup, isolated restore, maintenance window, exact reconciliation and safe reversal | Must reconcile all post-cutover writes before returning to old DB; code rollback alone is insufficient | Contingency not triggered: A/B have not been proven impossible; no formal export attempted |

Recommendation: **A first**, because it preserves the same member D1 and origin
without creating another authentication boundary. Keep **B as the implemented
fallback prototype**. B is not a workaround for denied original-Site publishing.
Do not start C while A/B feasibility remains unconfirmed.

## Read-only platform facts collected in Phase 3

- Original Locked `appgprj_6ac832f53dc48191aba115ae4ad6a064`: v20, current role owner,
  custom access with one allowed owner and no groups; no linked automations.
- Probe `appgprj_6ad569d4c89c8191a573bd4568f3bcda`: private v2; unchanged. No version
  save/deploy, config or storage operation was performed.
- Original Locked configuration revision 13. Only names/Secret flags were emitted:
  DATA_JOB_OWNER_PRIVATE; FUGLE_API_KEY; INTRADAY_FUGLE_CONTRACT;
  INTRADAY_FUGLE_FALLBACK; MEMBERSHIP_ADMIN_MEMBER_ID;
  PREMIUM_DATA_DISPATCH_TOKEN; PREMIUM_DATA_SYNC_KEY; PREMIUM_DATA_UPSTREAM;
  STOCK_LENS_MODE. Secret contents were not inspected/output/copied.
- Historical failed deployment `appgdep_6ad4e13f191081919e238afc5bde5c56`, saved
  version `appgprj_6ac832f53dc48191aba115ae4ad6a064~appgver_8d3592fd25a08191b554fffe557eb761`,
  config revision 13: status failed, exact failure **Unauthorized**, timestamp
  **2026-10-18T15:10:20.476760+00:00**. No granular request ID or permission cause
  is supplied by that result. Owner metadata does not prove publishing rights.
- Supported save/private-deploy tools exist and were used successfully for the
  separate Probe in earlier phases. This does not prove old Locked authorization
  or solve its Site-specific failure. This phase made no publish attempt.

Official sources checked:
- https://help.openai.com/en/articles/20001339-creating-and-using-chatgpt-sites
  describes save/review/publish, permission controls, code-only rollback and that a
  failed publish may already have changed the DB. It also now distinguishes
  regional hosting (updates to existing Secret values can affect runtime without
  republishing) from other hosting (publish applies env changes). Original Locked's
  hosting behavior/current /api/mode was NOT verified, so Secret presence/revision
  alone cannot establish whether mode is now effective. Do not blindly republish
  merely on an old assumption about Secret propagation.
- https://developers.cloudflare.com/d1/worker-api/d1-database/
  documents transactional D1 batch semantics; it does not make the local SQLite
  async transaction implementation production-compatible. D1 dump() is limited
  to alpha databases; do not assume it is a modern Sites full-backup solution.

For official support: use the exact original Site, saved version, failed deployment,
revision, UTC timestamp and error above; request server-side identification of the
publishing principal/Workspace grant and supported reauthorization/remediation.
Do not change RBAC, use another account, create a replacement Site to evade denial,
or repeatedly retry that deployment. Reauthorization cause/path remains unknown.

## B. Preserving original accounts/credits/history

A preserves them by retaining the existing DB and data access, contingent on a
safe authorized deployment and unchanged schema/binding. B is conditional: original
membership storage stays the one authority; new Site re-login verifies the entered
password there and receives a NEW client-bound session. Original cookies, sessions
and password hashes are not copied to the new Site. The new BFF stores no member
or quota ledger. Current prototype reuses existing member login/password hashing,
UUID Admin initialization, quota finalization and per-stock/day unique accounting.

Cross-Site hosted D1 sharing, RPC hosting reachability and formal DB isolation/
restore capability remain unproven. No formal member rows or DB UUID were read.
A working synthetic SQLite flow is not proof those platform capabilities exist.

## C. Local files and actual behavior

`prototypes/membership-authority/`:
- protocol.ts: HMAC envelope and response binding, bounded parsing, payload schema,
  nonce/time/audience/operation checks and AEAD receipt protection.
- authority.ts: actual subject/role lookup and existing ledger engine orchestration.
- legacy-adapter.ts: read-only credential/status preflight before old login writes.
- sqlite-store.ts: local sessions/nonces/encrypted receipts and atomic local queue.
- bff.ts: same-origin CSRF/cookie boundary, one bounded transport call, fail-closed.
- test-entry.ts: local library exports; tsconfig.json: isolated strict check.
- README.md: implementation, failure semantics and intentional production gaps.

`tests/membership-authority-phase3.test.mjs`: synthetic integration/security/fault
suite. No existing app/API/member/UI/schema file changed. Existing ledger tables
are reused; three RPC metadata tables exist only inside in-memory SQLite. No
migration file or formal deployment artifact/entrypoint was added.

## D. Validation

- New prototype suite: **25/25 pass** (includes fixture teardown).
- Existing focused suite: **194/194 pass**, re-run this phase, including actual
  guarded APIs, Admin/ledger, Source/cache and analysis/chart regressions.
- Combined: **219 pass, 0 fail**. In-process requests only, synthetic members,
  generated in-memory keys, isolated SQLite. No formal market provider request.
- Scoped prototype strict typecheck: **pass**, no errors.
- Full root typecheck: **145 existing errors**, exact normalized match to the
  f08 integration baseline; **0 new diagnostics**. Not a clean full typecheck.
- Existing app local production build: **pass**. Build output contains no prototype
  protocol/session/timeout markers; no app or Worker route imports it.
- No new UI: 18 shared analysis hashes, 3 integrated file hashes and 56 protected
  Locked/schema/transport hashes retain the prior integration assertions. Actual
  MA60 renderer, day/week/month raw-adjusted geometry, CDP summary and heatmap
  tests re-ran. Browser tests were not repeated because UI files are unchanged;
  previous 390/430/1440 day/night result remains historical, not a new formal test.

Cases include login/logout/expiry, wrong credentials/forged bearer, audience/client
mismatch, CSRF/Origin, persistent nonce replay, spoofed Admin headers, UUID Admin,
five credits/exhaustion, same-day duplicate and concurrent final credits, shared
ledger across two fresh client logins, request timeout/response-body stall, lost
login/logout/consume response retry and receipt-failure atomic rollback. See
prototype README for why a lost response after commit is NOT zero-write evidence.

## E/F/G. Production blockers and least privilege

**Not eligible for controlled formal integration/deploy yet.**

A needs an officially supported old-Site publishing/Secret-propagation path,
confirmed current runtime mode, unchanged schema/binding and acceptable backup/
restore evidence before any separately authorized deploy. Prior Unauthorized is
not attributed to a specific role or platform policy without evidence.

B additionally needs:
1. A sanctioned host with access to the ORIGINAL member ledger; no assumed shared
   binding, DB copy, duplicate ledger or new public member service.
2. Approved durable replay/receipt/session metadata and a D1-native atomic adapter
   that joins idempotency completion with quota mutation across invocations. The
   local SQLite transaction + test SAVEPOINT is not that adapter.
3. All 22 protected API admissions using centrally validated sessions/entitlements;
   this phase intentionally does not replace their proven local-session guards.
4. Server-resolved trading dates and validated analysis completion before consume;
   the prototype's supplied date is only a ledger test input.
5. Client-specific keys, audience, allowlisted origin/endpoint, rotation/revocation,
   rate limits, scoped Admin behavior, TLS, response authenticity and runtime tests.
6. Proven DB backup/restore and least-privilege secret provisioning by the owner,
   never reused market Source sync/dispatch credentials.

Proposed names ONLY; no settings were created/read for the prototype:
- New BFF: MEMBERSHIP_AUTHORITY_ENABLED; MEMBERSHIP_AUTHORITY_URL;
  MEMBERSHIP_AUTHORITY_AUDIENCE; MEMBERSHIP_CLIENT_ID; MEMBERSHIP_CLIENT_KEY_ID;
  MEMBERSHIP_CLIENT_SIGNING_KEY (Secret); MEMBERSHIP_ALLOWED_ORIGIN;
  STOCK_LENS_MODE (exact locked).
- Authority: MEMBERSHIP_AUTHORITY_ENABLED; MEMBERSHIP_AUTHORITY_AUDIENCE;
  MEMBERSHIP_CLIENT_KEYRING (Secret with exact IDs/key IDs/scopes);
  MEMBERSHIP_RECEIPT_ENCRYPTION_KEY (separate Secret); MEMBERSHIP_ADMIN_MEMBER_ID;
  original member DB binding in the ORIGINAL authority environment only.
The local factories use injected objects and reject real domains; these names are
future deployment design, not implemented environment wiring or granted access.

## C contingency: migration safety outline, not execution

Only after evidence rules A/B out and new explicit authorization:
- Obtain a complete, consistent, private encrypted backup of membership closure:
  members, email_accounts (salt/hash/algorithm parameters), member_analyses,
  analysis_history, membership_periods and admin_actions; inspect FKs and any
  additional membership tables before deciding scope. Existing password format
  is PBKDF2-SHA256/100000 iterations, as code evidence only.
- Do NOT migrate active email_sessions/verification tokens or pretend they are
  valid on another origin. Invalidate/re-login; schema/data transition must keep
  original member UUIDs, quotas, charged unique claims and audit attribution.
- Restore only to proven isolated storage, verify schema/PK/FK/row counts/checksum,
  aggregate remaining credits and history; test password login without extracting
  passwords. No such formal export/restore was performed here.
- Freeze ALL original membership mutations (registration/login audit/session,
  quota/Admin/email verification), make final consistent backup, reconcile counts,
  then atomically switch the sole write authority after acceptance. No dual-write
  or unattended replication is authorized.
- Rollback after new writes requires another freeze and verified delta replay/
  reconciliation. Returning to a stale old ledger or restoring code alone is not
  a safe rollback. Stop if complete backup/restore or isolation cannot be proved.

## H. Shortest next action

Submit the exact original Unauthorized evidence to platform support and ask to
resolve old-Site publishing authorization and determine its actual Secret/runtime
propagation behavior. No further Site probing is necessary for this local phase.
After that evidence and data protection are available, seek one narrowly scoped
approval to verify old /api/mode and deploy the existing fail-closed artifact to
that SAME Locked Site without new migrations, retaining the original member DB.
Use a synthetic authorized test member for login, quota and Admin isolation before
any user cutover. Preserve every runtime Secret/market setting and paused schedule.
If A is conclusively unavailable, finish B's D1-native transaction adapter and
isolated hosted acceptance under a NEW separate authorization; do not deploy this
Node-only prototype. C remains a contingency, not an authorized next step.
