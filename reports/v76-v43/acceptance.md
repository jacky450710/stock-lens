# v76 / v43 candidate — live OTC session boundary

Status: CODE_VERIFIED / OFFLINE_TESTED. Real local network acceptance BLOCKED_EGRESS_POLICY. SITES_RUNTIME_NOT_TESTED. No Save/Deploy, D1 access, migration, Writer, Automation, credentials or membership/quota changes.

## Confirmed failure layers

1. `mergeEstimatedOtcHeatmap` called the completed-daily `priceIntegrity` validator on a validated live MIS quote. At 2026-11-05 13:50 Taipei, `latestCompletedDate()` is Nov4, so Nov5 live rows failed even though snapshot market dates already support separate markets. This is a completed-bar/live-quote mismatch, not a literal comparison to the TWSE date. Historical daily validation remains strict.
2. MIS `z="-"` previously discarded the row. The parser now selects a positive first bid, ask, or provider reference as an explicitly indicative reference. It preserves real cumulative share volume, nullable OHLC, and never creates a daily candle/provisional candle from that reference. Zero-volume rows have no invented treemap area. Main tile percentages are marked `參`; amounts remain explicitly estimated, not actual turnover.
3. Source signed quote/summary now use completed-date entitlements with separate current-date quote metadata. Locked permits current-date summary observations but still requires completed-date membership entitlements and original HMAC/auth checks. Future dates remain rejected.
4. Main stock quote falls back to the last actual Yahoo/FinMind daily candle when MIS has only bid/ask/reference. History, institutional, valuation and revenue remain independently validated. Missing external datasets are not fabricated or globally marked verified.

## Evidence and limits

- Synthetic frozen-clock test: Nov4 TWSE + 200 Nov5 MIS quotes survive main universe/treemap selection at 390px; markets retain their own dates. **200 is a synthetic regression count, not real market coverage.**
- Actual Source HMAC → actual Locked gateway test checks Nov5 summary and Nov4 member entitlement; no quota deduction or DB mutation. Test membership is synthetic.
- Stock handler tests use fixture/synthetic provider responses and actual Resolver/chart calculations. They do not establish current 6173/6274/8086 completeness or actual mobile rendering.
- `scripts/verify-otc-live-handler.mjs` bundles the actual product API handler, Resolver/chart/decision modules. Only Cloudflare Runtime bindings are replaced; DB access throws. HTTP uses the inherited real fetch/proxy, no HTTP fixtures or SQLite. This is local Handler execution, not the entire deployed Worker or Sites Runtime.
- Enforced managed egress allowlist excludes MIS/Yahoo/FinMind. Default preflight fails closed. One `--network-probe` invoked actual `/api/stock?symbol=6173`: Handler HTTP503 `OTC_HISTORY_ALL_SOURCES_FAILED`; real MIS/Yahoo fetches ended `TypeError`, cause `Request was cancelled.`, **before any upstream HTTP status**. These are not official HTTP403/302 responses. No proxy bypass. FinMind and remaining stock/heatmap cases stopped/not executed. See `live-handler-probe.json` in Source report.
- Real >150 OTC tiles and complete three-stock gate did not pass. No formal Sites/API/browser/Safari acceptance. No deployment performed, as the latest Owner instruction requires successful real external Handler acceptance first.

## Commands and results

| Check | Result |
|---|---|
| `node --test tests/otc-live-date-boundary.test.mjs tests/otc-direct-pipeline.test.mjs tests/personal-otc-market.test.mjs tests/estimated-otc-heatmap.test.mjs tests/finmind-fundamentals.test.mjs` | 33/33 |
| Source related regression command in `regression-command.sh` | 260/260 |
| Locked related regression command in `locked-command.sh` | 52/52 |
| Existing isolated cross-version harness | 18/18; command recorded in test log metadata below |
| `npm run build` both repositories | PASS |
| `npx --no-install tsc --noEmit --pretty false --incremental false` both, same dependencies against exact deployed Git baselines | Source127→127, Locked137→137, new0; full typecheck remains FAIL |
| ESLint JSON diagnostic comparison on actual changed TS/TSX/MJS, normalized message without code-frame line changes | Source58→58 errors; Locked37→37 errors; no added errors/warnings. This is changed-file comparison, not a globally clean lint. |
| `git diff --check` both | PASS |
| Six shared module byte/hash comparisons | identical |

No SQL/migration/schema/deployment/binding/env files changed relative to deployed baselines. This local diff does not establish formal pending migration or backup status. Frozen PR62 persistence modules untouched.

## Production retained

Source v75 / Environment Revision23 / commit8b356b7a0cb1aa2eea3c177938510a90f49b55fa / deployment appgdep_6aebc94a7454819188b16023baeeb320.
https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/

Locked v42 / Environment Revision4 / commitb44227bb92eeb64fc99f8c6894400eb47dda8710 / deployment appgdep_6aebc5e5b14081918616206689150707.
https://stock-lens-deployment-probe.jacky-peggy-6679.chatgpt.site/

Versions/deployments are the last checked native platform metadata; no new version was saved. v76/v43 are candidate labels only.

## Next necessary action and rollback

Use a supported execution environment permitted to reach MIS, Yahoo and FinMind; run the real Handler script once, retain JSON and check all four cases. Granting a code-level switch cannot change managed egress policy. If any dataset is unavailable, retain its reason and do not deploy on a fabricated all-fields-success claim. Runtime/Safari acceptance remains separate.

Rollback candidate code with Git revert of each eventual candidate commit; formal production was not changed. No D1 rollback needed or attempted.

## Actual source modifications

- `components/stock/market-heatmap.tsx`
- `lib/dataset-validation.ts`
- `lib/estimated-otc-heatmap.ts`
- `lib/heatmap-labels.ts`
- `lib/heatmap-layout.ts`
- `lib/live-market.ts`
- `lib/market-reader-source.ts`
- `lib/personal-otc-market.ts`
- `lib/personal-otc-stock.ts`
- `lib/stock-client-cache.ts`
- `tests/market-source-locked-integration.test.mjs`
- `tests/otc-direct-pipeline.test.mjs`

## Actual Locked modifications

- `components/stock/market-heatmap.tsx`
- `lib/dataset-validation.ts`
- `lib/heatmap-labels.ts`
- `lib/heatmap-layout.ts`
- `lib/live-market.ts`
- `lib/locked-v2-market-reader.ts`
- `lib/stock-client-cache.ts`
