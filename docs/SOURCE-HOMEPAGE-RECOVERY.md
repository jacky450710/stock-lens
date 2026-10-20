# Source homepage recovery

Baseline: Source v26 / 3a970e4be1be402cba449add7385e97555e36d5c.

The dedicated Reader entry rejected `/` and static assets before the existing
application router. This produced maintenance JSON instead of the product.

The correction dispatches only GET/HEAD `/` to the original application router,
with only its ASSETS binding. Explicit asset paths are served by ASSETS. All
browser market API reads (including the existing same-origin, body-free analysis
POST) reuse `publishedMarketResource`; no legacy API handler is dispatched.
The signed Locked Reader remains independently HMAC protected. The Source private
access policy remains required outside the Worker.

All member/admin/internal/update routes, server actions and unknown APIs remain
rejected. The runtime SELECT allowlist still hides provider/Writer secrets,
denies mutations and sensitive member reads, and rejects project background
work. Scheduled delivery remains inert. No migration or storage declaration is
added. Source Writer and daily schedules remain paused.

Verification: focused entry/capability tests; complete build; actual built Worker
in local workerd renders HTML and serves referenced assets with no outbound fetch,
no D1 and no credentials. Local success is not production-browser acceptance.

Deployment must retain the current Source bindings/settings/audience. Roll back
to the saved preceding version only if necessary; code rollback is not database
recovery. This change makes no D1 writes. Cached market dates remain unchanged;
force refresh re-reads published data and does not claim to run a Writer.

Independent Cloudflare test continuation (backup/migrations already completed):
`node scripts/complete-remote-test.mjs --env test` in market-data-service.
Codex currently lacks Cloudflare API egress/credentials; the owner-local command
must supply actual remote URL and readback evidence before an application cutover.
The independent D1 recovery result does not prove Sites Source recovery.
