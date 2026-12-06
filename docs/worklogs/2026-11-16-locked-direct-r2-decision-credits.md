# Locked direct R2, decision history, additive admin credits

Scope: Cloudflare Pages Source/Locked only. NAS, SQLite, Cloud Sync, R2 objects, member records and original Sites unchanged. No migration or hosted member mutation is needed.

## Changes
- Locked Pages uses native `STOCK_LENS_R2` -> `stock-lens-private` after existing Gateway admission. No Source HTTP hop for this transport. Original Sites signed Reader stays available outside the Pages flag. Private read engine is shared, while identity, admission, HMAC Gateway, stock/date entitlement and charging stay Locked-specific. The application exposes bounded allowlisted GET/HEAD (and internal manifest-list) reads; no R2 writes.
- Deployment config binds the existing bucket. Bootstrap PATCH touches only R2 bindings, never environment Secrets. No additional R2 access keys are required.
- Decision observations now consume the same validated shared stock days as Chips, independent of price-history arrival. Actual sums and observed buy-day ratios display even when a period is partial; missing calendar proof never becomes complete.
- Successful downloads with SHA-256 but zero valid stock records count as downloaded shards for IndexedDB generation caching. Stock-quality warnings remain; network failures still remain incomplete.
- Admin quick +3/+4/+5/+8/+10 and custom positive integer use existing add_quota; used count, status and expiry remain intact. Existing server row lock, admin role enforcement, operationId and audit trail retained. No test modifies a hosted member.

## Verification
Both production builds pass. Source readonly routing suite:10 checks. Shared decision/replay tests:9. Existing Gateway/Reader security tests:57, plus5 direct-binding/additive-quota tests. Native-binding fixture hydrates1955 stocks(TWSE1058,TPEx897),121 shards,65 sectors,zero Source HTTP calls and zero analysis charges. Chrome admin smoke checks quick/custom additive actions and rejects invalid input; no uncaught exceptions. Progressive star-map/replay Chrome suite passes including20-day loop and fixed400px canvas. Shared parity305 files and9 Locked security baselines unchanged.

These isolated results do not substitute for an actual member session on production. Deployment and anonymous refusal are checked separately in Actions artifacts. Do not claim authenticated live acceptance or a guaranteed sub-second end-to-end time without that evidence. Incomplete60-day histories remain partial.
