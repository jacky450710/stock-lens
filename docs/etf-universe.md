# ETF universe and publication

The TWSE seed is a captured official exchange product registry, not a curated ETF whitelist. Captured source/time are stored with every entry. Active/passive membership comes from the exchange managerType filter; TPEx discovery uses its official OpenAPI schema and the official A/D code classification. Unknown or unavailable markets are reported as coverage gaps, never filled with stocks or inferred ETF records.

Full equity holdings require a dated, fund-identified all-row report with a declared component count, or the documented Fugle all-components date-range contract. A reported total equity weight is reconciled when supplied; it need not be 100% because cash, futures and bonds are separate. JoJoRadar full reports remain attributed as secondary issuer-linked reports. Provider delta fields and partial announcements cannot manufacture a previous snapshot.

Publication validates both reports, preserves the old full report as previous, rejects date regression, and atomically switches the trusted snapshot before mirroring both full reports in a D1 transaction. Partial/unavailable fetches only update health records. The list reads mirrors published through this gate in bounded bulk queries, and only pairs with two distinct valid dates participate in ranking.

D1-first API returns immediately and retains refresh with Worker waitUntil. Refresh rotates across the whole master in batches of eight; each fund has a one-hour TTL and market metadata a one-day TTL (failed sources retry after an hour). The currently selected ETF is included without becoming a whitelist. Existing legacy etf-holdings:active/passive delta snapshots are preserved but not promoted to full reports.

FUGLE_API_KEY is optional, server-only and must have access to the documented ownership ETF holdings endpoint. Without it, verified public full reports accumulate on different data dates. Missing history remains explicitly unrankable; no previous holdings are inferred from announced changes. Pure-bond/derivative ETFs remain in the master but may have no stock holdings and therefore no stock ranking.

Stock resonance exposes every covered fund with its own dates. Synchronous counts only combine the same current/previous report period; holdings-share/weight divergence is counted separately. Shares changes can also reflect subscriptions/redemptions and corporate actions and are not executed buy/sell trades.

Both Sites use the same modules and component. The existing server membership permission is applied only when STOCK_LENS_MODE=locked. ETF calls do not consume stock-analysis trial quota.

Tests use explicitly synthetic holdings in temporary local D1. They are not production coverage evidence. Official registry counts, production D1 counts and browser fixture counts must be reported separately.
