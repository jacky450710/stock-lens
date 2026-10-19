# Premium Locked administrator provisioning

The existing `/admin` UI and `/api/admin/members` use the Site's own `DB` binding.
No credentials or member records are imported from another Site.

The Site owner selects an existing member's immutable UUID through the protected
Sites database viewer and sets `MEMBERSHIP_ADMIN_MEMBER_ID` as a secret runtime
variable on **Premium Locked only**. Selection must identify the intended owner's
existing account; an email string is never the runtime authorization rule.

After deployment, a successful password login or an existing valid server session
initializes that exact account's persisted `admin` role. Registration, an email
verification flag, client headers and reading a member record cannot provision
an administrator. Suspended accounts cannot be initialized. Initialization uses
a D1 batch and records `admin_provision` in `admin_actions` once per member UUID.

The current member response then supplies the existing admin entry. All admin
API calls and the dynamic server page retain their server-side role guard.
Clear the provisioning variable before permanently revoking this administrator.
No database migration is required.

Focused verification: `node tests/premium-admin.test.mjs`.
