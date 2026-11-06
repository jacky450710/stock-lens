# Formal result: PARTIAL

Both native deployment calls succeeded: Source v80 / Revision 23 and Locked v47 / Revision 4. Exact deployed code commits, deployment IDs and sanitized Worker events are in `deployment-receipt.json`. Subsequent receipt-only GitHub commits are not deployed code.

Real Source v80 scans show 300 requested, 273/275 incoming and 267/269 retained valid observations on 2026-11-06. These are separate scans, not 536 distinct stocks. MIS HTTP 200 JSON acquisition above 200 is therefore proven in Sites Runtime.

However another invocation has 50 valid rows after MIS 520/timeouts; the main publication gate reports zero OTC published with `OTC_BROAD_COVERAGE_INSUFFICIENT`, observed=50. The partial 50 are not presented as a full market. A scan log is not proof that the caller received the final heatmap JSON. Native invocation metadata also records canceled heatmap requests (109–260 ms CPU; cancellation is not evidence of CPU limit 1102). No stable final API response above 200 is proven by the retained logs.

The old cache being gone cannot be undone; surviving old rows would retain their own original date under the new book. Cache API retention remains best-effort and may be lost or interrupted by canceled invocations. Cross-isolate atomicity is not guaranteed. The synthetic 722-row rollover/HMAC replay passes but is not a recovered production 722-row snapshot.

No genuine iPhone/Safari visual acceptance was possible. The requested padding is deployed and tested as a CSS contract only. Native log queries reach the 100-event cap, so the trace is incomplete. No disabled diagnostics, Writer, Automation, D1 write, migration, or sharing change was used for verification.

Remaining acceptance: a completed authenticated `/api/market-heatmap` JSON response with >200 OTC rows, followed by iPhone viewport verification and a next-session retained-book check. There is currently no supported browser/request executor in this session, and chatgpt.site outbound access is disallowed. No repeated user diagnostics were requested. This release fixes proven code paths but does not declare full OTC recovery.
