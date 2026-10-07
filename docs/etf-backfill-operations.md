# ETF unattended update operations

ETF UI and all ETF data modules are identical on both V2 branches. Locked membership remains independent.

## Source and publication

`lib/etf-issuers.ts` resolves each listed ETF by issuer. The registry contains 11 issuer-specific adapters; registration does not prove an issuer supplied usable data. Verified internal fund IDs bootstrap discovery, not the market universe. New funds use the issuer listing or fail explicitly at the mapping stage. Official full reports precede the verified secondary all-holdings endpoints. Missing quantities are rejected, not zero-filled. Undated responses, marketing excerpts and tomorrow's PCF applicable dates cannot become trusted reports.

Current and previous dates come from each report, never the request date. Cathay and Nomura API responses without a verifiable disclosure-date field are rejected. Morgan PCF Valuation Date alone is insufficient proof of a holdings date. XLSX downloads require an actual holdings date; AB's dated official Portfolio-Holding filename is an explicit date contract. HTML adapters try same-host holdings XLSX links published by the issuer before secondary fallback. No issuer historical URL is invented. The current supported historical request adapters are EZMoney, Nomura, Cathay and FHTrust; only explicitly dated responses are publishable.

`etf_holdings_reports` retains every validated fetched report. `data_snapshots` holds the gated current/previous pair. A failed fetch or validation preserves both. Aggregation requires complete, distinct-date pairs and groups identical disclosure intervals. Missing funds never contribute zero positions. Corporate actions with unresolved effects are excluded from common directions. The L1/L2/L3 rules live in `lib/etf-resonance.ts`.

## Authenticated unattended writer

Both current Sites are verified owner-private. The runtime settings `ETF_JOB_OWNER_PRIVATE=1` and `ETF_JOB_OWNER_EMAIL` enable shared-public-market writers at `/internal/etf-backfill` and `/mcp`. Sites dispatch owns the private access boundary; a forwarded non-owner email is denied, as is a cross-origin browser write. These tools do not access any membership records. Do not enable this setting on a public Site. Disable it before expanding the access audience, or replace it with a separately verified owner authorization boundary.

Sites service access may call the owner-private writer without a membership cookie. Obtain the supported service credential from `get_site` for that exact project; use only `OAI-Sites-Authorization` over HTTPS to that Site. Never persist the credential in source, a task prompt or logs. Source access is separate: the Worker reads public issuer reports, with optional configured secondary API access. There are no visitor connected-app dependencies.

`POST /internal/etf-backfill` with JSON `{"action":"backfill"}` runs a bounded batch. Repeat while `remainingDue > 0`. A lease prevents overlapping writers. Each response reports processed codes, independently dated counts, errors and next retry. JSON `{"action":"diagnostics"}` reads per-fund stages and the retry queue. The stateless MCP equivalents are `etf_backfill` and `etf_diagnostics`.

## Scheduling and verification

Requested Taipei retry times: weekdays 18:00, 19:00, 20:30 and 22:00. A fresh cloud task must reopen the exact Site, confirm it remains owner-private and obtain supported writer access. Invoke the writer repeatedly until no due funds remain, then read diagnostics. Run separately for both V2 project IDs; never use a legacy Site or preview D1. A failure after 22:00 keeps the latest trusted report and schedules next-day 18:00; it is not permanent unavailability. A newly listed or first-seen ETF enters the persisted queue without a whitelist.

The Worker exports a scheduled handler, but that alone does not register a production cron trigger. Native Sites scheduling must be configured only after its unattended writer is verified. Publishing a Site or installing its MCP plugin alone does not prove a backfill ran. Record actual native schedule creation, writer response and production D1 readback separately. When external verification is blocked by Codex network policy, report that limitation without claiming production holdings, aggregation or scheduling passed.

## Readback

Production D1 tables: `etf_master`, `etf_holdings_reports`, `etf_refresh_status`, `etf_source_status`, `etf_retry_queue`, `etf_backfill_jobs`. Diagnostics include source mapping, individual HTTP/parse attempts, actual current/expected/previous counts, last successful holdings date, last success timestamp and next retry. No secrets enter diagnostics. Native Sites table tools can inspect production metadata. Do not substitute local fixtures for production coverage counts.
