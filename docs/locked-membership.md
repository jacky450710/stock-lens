# Locked V2 membership

This implementation and deployment target only `stock-lens-v2-locked` and project `appgprj_6ac4ce098c108191b1f50556d00c17e7`. Do not deploy the Unlocked checkout.

Accounts use email/password, salted PBKDF2-SHA256, and hashed session tokens in HttpOnly/Secure/SameSite cookies. Missing mail credentials do not block signup, login, trials, or administrator operations. Email verification remains pending until delivery is available.

New accounts receive five trial analyses. A successful stock API response commits its stock/market-date entitlement and analysis history atomically; duplicate stock/date requests cost zero. Data/provider failures do not commit usage. Active members and administrators are unlimited. Pending, suspended, expired, and exhausted trial accounts are gated before market components mount; administrator APIs and the administrator page also enforce database roles on the server.

Migration `0002_naive_zombie.sql` adds member status/role/usage metadata, analysis history, membership periods and audit history. It preserves existing accounts, password hashes, sessions and stock/date grants. The `sessions` and `trial_usage` views expose the existing canonical ledgers without replacing them.

## First administrator

The current Site audience is owner-only. Its runtime configuration enables a one-time private-owner bootstrap using `MEMBERSHIP_OWNER_BOOTSTRAP=1` and server-side `MEMBERSHIP_ADMIN_EMAIL=jacky450710@gmail.com`. While the Site is owner-only, Jacky can register that email with his own password; the server persists the administrator role and an audit entry. Once any database administrator exists, new registrations cannot bootstrap another administrator. Client-supplied role fields are ignored.

Before opening the Site to other visitors, first complete Jacky's registration and confirm his database administrator role, then remove the bootstrap flag. Do not enable owner bootstrap for a public audience. Existing verified legacy administrator accounts matching the configured server email retain their administrator access. No administrator email is hardcoded into the frontend.

## Focused verification

- `node tests/v2-membership.test.mjs`: registration, login, sessions, atomic/deduplicated quotas, member states, administrator controls/audit, optional mail failure and preservation migration.
- `node tests/locked-member-ui.test.mjs`: anonymous component gate, auth entry, member details/history, exhausted quota, role-based links, navigation and administrator filters.
- `npm run build`
- `node tests/locked-membership-worker.mjs`: compiled production Worker with a real local D1 binding, including guarded administrator page rendering and successful/failed stock API charging. Fixtures and test accounts are seeded only into a new local test database, never production.

Live production runtime verification is separate from these local Worker/D1 checks. A Codex network-policy rejection does not establish a production application failure.
