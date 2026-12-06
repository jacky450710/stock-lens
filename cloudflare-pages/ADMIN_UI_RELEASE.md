# Jacky member administration UI

Scope: Pages admin UI and existing authorized queries only. No member records,
roles, quota rules, Gateway/HMAC logic, database schemas, Secrets, NAS or R2 data
are changed. Source remains readonly; management stays admin-only on Locked.

Changes:
- Remove AdminDataStatus from the admin UI and its disabled Writer requests.
- Add loaded-member summary, instant case-insensitive email search and five
  status filters. Unverified uses the actual email verification flag and does
  not change account access. Administrator accounts are excluded from paid/trial
  counts. The existing service returns at most 100 members: capped lists clearly
  say "已載入", and reuse the existing email-search API for older accounts.
- Native accessible details rows default closed, approximately 63px on mobile.
  Expanded panels have two-column facts and 2x2+1 common actions. Preserve custom
  expiry/quota controls, history, notes, audit records, operation IDs and readback.
- Show specific login, admin-permission, configuration and temporary-service
  messages. Read failures preserve already loaded data. Writes are never retried
  automatically; uncertain outcomes ask the operator to check current state.

Validation before push:
- Source and Locked builds: PASS.
- 37 isolated security/logic tests: PASS, including existing real Gateway/RPC
  fixtures and five new admin tests. Authorized list/search/history do not change
  member/quota/history state; anonymous and ordinary members remain denied.
- Source readonly runtime tests (10) and Locked bootstrap regression: PASS.
- Shared frontend parity: 192 shared files, 9 protected files: PASS.
- Isolated actual React component in Chrome at 390x844: PASS, seven collapsed
  rows visible, no horizontal overflow, light/dark, search, filters, expansion,
  unchanged action payload/readback, 401/403/503 and capped-list search.

The UI browser server contains synthetic accounts and binds only localhost. It
is not a production auth override and is never included in a web build. Screenshots
are synthetic. Real member data and privileges were not changed for testing.

The parity manifest now anchors the previously deployed and explicitly verified
Pages security files to commit e23854393400445f24c0bcc0ec47d1fe04a726c5.
Those files were compared with GitHub before updating stale legacy hashes; this
UI release does not modify them. The parity script also resolves the repository's
shared Gateway path outside the two web build roots.

Live acceptance is reported separately by GitHub Actions: exact Source/Locked
revision deployments, Source R2, anonymous denial and real Chrome login hydration.
A real administrator session was not available to the automation; synthetic admin
UI testing must not be presented as a real production account mutation test.
