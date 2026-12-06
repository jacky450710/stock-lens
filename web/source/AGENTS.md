# Stock Lens dual-site release contract

Owner requires all requested product/UI changes to be synchronized and deployed to both active Sites, preserving their existing audiences:
- Unlocked: https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/ (appgprj_6ac7d3e5dd448191a733e606cae4b7b2)
- Locked membership frontend: https://stock-lens-deployment-probe.jacky-peggy-6679.chatgpt.site/ (appgprj_6ad569d4c89c8191a573bd4568f3bcda)

The legacy name Deployment Probe belongs to the active member Gateway frontend. Do not choose another legacy Locked site from its title alone.

Before publication run scripts/verify-dual-site-parity.mjs with the other checkout path and test both Readers. Keep docs/dual-site-shared-files.json current when adding frontend dependencies. Source Reader additions are deployed before the Locked client when backward compatible. Build/package each exact pushed commit separately. Do not claim dual release if one deployment failed.

LockedGate, fail-closed site identity, session/entitlement checks, HMAC, quota/idempotency and its existing membership Gateway must be preserved. Never copy Unlocked worker, homepage admission, runtime secrets, hosting identity, DB binding or authentication code over Locked. Private R2 credentials stay exclusively on Source; Locked uses the authenticated signed Reader. No unauthorized database, migration, member record, Secret, automation or Writer changes.

After deployment, put BOTH complete clickable URLs at the TOP of the final reply, then report both versions and validation limits. Never substitute isolated fixtures for real member production verification.

## Owner GitHub / Cloudflare release transport

Owner authorized publishing these applications to private GitHub `jacky450710/stock-lens`, branch `deploy/pages`, under `web/source` and `web/locked`. Preserve all other paths, especially NAS collector/history. After future dual-Sites changes, mirror current application sources and `cloudflare-pages/` deployment helpers to that branch using the authorized GitHub connector (no credentials committed). NAS polls that branch and deploys only changed revisions once the Owner installs/configures the script. Pages-only builds may pin the signed Reader to the configured Pages Source origin in their isolated build directory; retain Sites runtime/security files and member Gateway/HMAC/quota mechanisms. Never claim Pages is live from a build alone; confirm Cloudflare deployment/public access.

## Owner-authorized Pages direct R2 transport (2026-11-16)

The latest Owner instruction supersedes the legacy Source-only transport rule for Cloudflare Pages: Locked Pages uses `LOCKED_V2_READER_TRANSPORT=r2-binding` and the private `STOCK_LENS_R2` binding. Mirror only the readonly data engine; retain Locked identity, Worker, Gateway HMAC, session, stock/date entitlement and charge/idempotency boundaries. No R2 credentials go to browsers or Git. The existing Sites signed transport remains the default outside Pages; do not modify existing Sites deployments.

## Candidate review gate

Follow the root [Code Review Rules](../../AGENTS.md) for every change. They govern whether a candidate may move to a protected branch or trigger a production deployment. Existing hosting, build and access contracts above still apply.
