# Five coordinated repairs on the existing Sites official read-through

Base: Source v45 / Locked v19. No architecture, credentials, membership storage, D1 writes, migrations, Writer or Automation changes.

- TPEx redirects retain original HTTP status and safe origin/path/Content-Type/Location metadata in server logs. `/errors`, authentication/challenge pages, foreign origins and HTML are never accepted as quotes. Server-side TPEx access still requires actual successful HTTP evidence; do not claim a parser change fixes an upstream redirect.
- Institutional windows use the TWSE official annual holiday calendar and separate actual 1/3/5/10/20/30/60-session sets. Full totals and decision inputs are null when any expected session is missing; observed partial totals are separately labeled. Original backfill no longer gets stuck on a holiday. The stock's chips panel offers bounded authenticated read-only continuation: at most four dates per Source request, concurrency two, at most15 pages, immediate stop on error, no automatic retry. Each cursor is bound into the existing HMAC request; no client-supplied institutional values enter the backend. Successful pages update the same current-stock chart and period views without a membership mutation.
- Priority ETF selectors cover0050/0056/00878/00981A. Current and prior issuer requests reuse original full-report contracts with no evidence writes. Historical Yuanta weights need their own date evidence: a PCF date or requested date cannot relabel current weights. Raw two-period counts remain distinct from adjusted changes. Missing corporate-action coverage produces `unverified`, never buy/sell/resonance.
- Intraday reuses the already configured `INTRADAY_FUGLE_FALLBACK=1` plus exact `lots-start-regular-v1`. A newer explicit `MARKET_INTRADAY_LIVE_ENABLED=0` still overrides; absent/incorrect opt-ins fail closed. No Secret value is changed. Only the server gets the existing Fugle key, only on explicit60-minute reads; one request, normalizer, local limits and cooldown remain. No Yahoo request or invented bars.
- Flow layout has a concise market/date line, optional detailed errors/source/times, safe missing timestamp formatting, and wrapped mobile controls. Long periods with insufficient samples do not reuse the short-period bubble coordinates.

Saved real official T86 captures and annual calendar cover32 sessions through2026-10-22. Period regression totals for2330 are evidence from direct official HTTP captures, not a claim that the private Sites browser has completed all continuation requests. Synthetic issuer/key fixtures verify edge cases only.

Production acceptance must separately establish TPEx success, actual two-period issuer availability, Fugle entitlement and user/member rendering. Do not substitute local regression or deployment status for that acceptance.

Rollback: preserve Source v45 and Locked v19. Restore those saved Site versions through native owner-private deployment if a major regression appears; configuration revisions remain16 and4. This is code rollback only, not database restoration. No database restoration is needed or authorized by this change.

## Four-day continuation repair

Source v46 / Locked v20 follow-up: the initial four-date enrichment was never automatically continued; Locked forwarded `before` at the route layer but rejected it in the signed transport allowlist. The chips panel now automatically runs one bounded 15-page read-only chain. Each cursor must match the exact next official calendar date. All groups use integer shares; displays use up to three decimal lots (259100 shares = 259.1 lots). Cards and trend chart use the same expected session set, and only complete windows receive full-period totals. TPEx uses its own dated report contract and explicitly stops on access/schema errors; it is never replaced by TWSE rows.

Sixty real official T86 reports (2026-07-28 through 2026-10-22) are captured for regression. This does not establish completion in private production Sites. No D1 writes, migration, Secret, membership, Writer or Cron change.
