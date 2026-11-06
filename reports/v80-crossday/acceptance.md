# v80 / v47 cross-session OTC heatmap repair

## Proven failure and limits

Native Sites logs from deployed Source v79 show MIS 25-symbol requests returning HTTP 520 (`text/plain; charset=UTF-8`) before JSON parsing. Yahoo 6173 subsequently returns HTTP 200 and 242 bars; the old heatmap then reports one OTC row. See `runtime-before.json`; timestamps are Unix milliseconds. This proves upstream failure plus single-stock substitution, not the cause of HTTP 520. WAF, request-length and server-session explanations remain unproven.

The old broad book expired after ten minutes; the heatmap also skipped the retained snapshot when any supplement existed. A one-stock quote could therefore displace the broad basis after rollover. The existing estimated merger already permits differing market dates: it was not a global equality filter.

## Changes

- `otc-universe-book.ts`: separate broad book, at least 100 rows, per-stock identity/date validation, SHA-256, bounded 72-hour retention based on original fetched time. Newer per-stock observations merge rather than replace the market. Cache API is best-effort, not permanent D1 storage or a guaranteed atomic cross-isolate database. Already expired/evicted 722-row data cannot be recreated by this patch.
- `personal-otc-market.ts`: six workers, 25 codes per request, at most 300 codes per invocation, 4.5-second scheduling budget, existing per-request limits and hourly budgets. Persist only bounded scan cursor/cooldown independently of broad publication. Stop bulk work on 401/403/429/520 and back off 60 seconds. Remove the fallback that promoted Yahoo 6173 alone to a market snapshot. No per-stock Yahoo or FinMind heatmap loop.
- MIS `pz` is a labelled indicative reference, followed by bid/ask/y. High/low are not invented closing prices; volume alone does not prove a trade. Actual trade OHLC checks stay intact. Source/Locked share the same added indicative basis.
- `market-reader-source.ts`: always attempt the retained broad baseline; reject fewer than 100 private OTC observations as a market publication, with observed count/error. Existing TWSE records remain. Post-gate publication logs distinguish published counts from discarded observations.
- Full signed 722-row integration revealed `stocks` plus duplicate `tiles` exceeded the unchanged 6 MB Reader cap. Remove the unused transport alias; both real clients derive canvas tiles from `stocks`. HMAC, byte cap and membership contracts are unchanged.
- Preserve row dates and display mixed date range/retained count. Apply requested top safe-area padding to both clients, retaining bottom safe-area space.

## Verification

All data in newly constructed 722/300-row scenarios is **synthetic fault/crossday replay**, not a recovered official market. Retained official fixture regressions remain separately identifiable by fixture source.

| Check | Result |
|---|---|
| Source affected regressions (exact command in source-regression-command.sh) | 262/262 |
| Provider/crossday suite | 23/23 |
| Locked membership/HMAC/quota/Reader regressions | 52/52 |
| Source / Locked UI contract checks | 3/3 each |
| Source / Locked `npm run build` | PASS / PASS |
| TypeScript baseline → candidate | 127→127 Source; 137→137 Locked; no new diagnostics |
| ESLint changed files vs same dependency baseline | Source 37→37 errors; Locked 9→9; no new diagnostics |
| `git diff --check` | PASS |

Provider command: `node --test tests/otc-crossday-book.test.mjs tests/personal-otc-market.test.mjs tests/estimated-otc-heatmap.test.mjs tests/otc-graceful-etf.test.mjs`.
UI command: `node --test tests/mobile-readability.test.mjs` in each checkout. TypeScript: `npx --no-install tsc --noEmit --pretty false --incremental false`. ESLint compares only changed TS/TSX/MJS files, normalizing line shifts, against 2f279fd Source and 2235306 Locked with identical node_modules. Whole-project TypeScript/lint are not green.

The main Source → actual Locked signed-Reader test verifies 722 rows survive rollover, exactly one becomes 11/06 and 721 keep 11/05, mixed-date metadata is intact, no duplicate tiles payload exists, and isolated SQLite total_changes does not change. This is not a formal D1 backup or formal Runtime market acceptance.

## Deployment protection and outstanding acceptance

No SQL/schema, hosting/DB binding, environment, Writer, Automation, membership, quota or HMAC changes. Build metadata migrations remain empty; this does not prove platform pending migrations are zero. Owner-private access remains one allowed user, no extra viewers/groups. Source Revision 23 and Locked Revision 4 are retained; Writer is default-off and HTTP diagnostics disabled. No D1 write or migration operation was issued.

Formal >200 current OTC rows, yesterday's 722 being available in surviving production cache, and iPhone visual acceptance are **NOT_VERIFIED**. The execution environment cannot request chatgpt.site or MIS/Yahoo/FinMind directly under its network policy, and no supported browser or native request-execution tool is available. Native deployment/log metadata can still be checked. A successful deployment is not successful source-data recovery. Deployment receipts and any post-deployment native log evidence are recorded separately.
