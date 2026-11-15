# Shared institutional cache and foreground request priority

- Individual detail subscribes directly to the already-loaded shared NAS analytics state. Exact symbol/market daily shares render independently of the individual stock API, daily K response or calendar completeness. 59-day data stays partial instead of disappearing.
- Missing daily closes use the R2 latest close with an estimate label. If no close exists, the chart plots actual lots instead; observed shares count as available for 1/5/20-day pills. No missing rows/prices are invented.
- Detail entry synchronously aborts registered background screener requests before current-stock requests start. Returning to the list resumes unfinished candidates; aborted stocks are not marked completed. Same-symbol public raw K cache is hydrated immediately; a separate cancellable foreground daily history request updates it. Late full stock responses do not erase a larger history. Shared institutional panels do not automatically refetch60 already loaded days.
- Locked server admission, quota, HMAC and9 security boundaries are unchanged; public cached display does not become an analysis POST or grant analysis permission.

## Verification

52 relevant Source tests and20 current Locked Reader/security tests passed; both production builds passed. 3701/1802 actual-component browser test used isolated60-day fixtures and deliberately delayed stock/history HTTP: cached chart rendered30 institutional bars and cached daily K,409ms measured for first chips check; both pool stocks remained populated after delayed responses. Background request count stayed6→6 while detail was open and rose to11 after returning. No runtime exceptions. This is fixture verification, not fresh real3701 provider data or a guarantee of500ms uncached external requests.

Existing TypeScript baseline remains Source126 / Locked136 diagnostics; none newly introduced in edited modules. The previously documented legacy Locked test failures remain outside this change.

## Cloudflare handoff

api.cloudflare.com CONNECT failed with403 in this environment. Current Sites Git is not a GitHub remote. An authorized private repository `jacky450710/stock-lens` exists; `deploy/pages` is the dedicated migration branch, preserving root NAS files. `cloudflare-pages/` contains Git-connected build and NAS pull/deploy helpers, with `web/source` and `web/locked` application trees. No live credentials are included.

Cloudflare account API deployment, NAS installation, public Pages allocation and membership/R2 end-to-end acceptance have NOT happened from this environment. Do not report planned pages.dev names as published URLs. Existing Sites deployment receipts are separate from future Cloudflare deployment receipts.
