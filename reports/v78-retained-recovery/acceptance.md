# Source v78 / Locked v45 — restore actual retained market history

## Confirmed program defects

1. The personal OTC detail path saved institutional progress but did not read that progress before a failed remote request aborted the institutional job. It now reads exact current and at most3 previous official-session progress keys, alongside retained snapshots and the remote request. Previously successful rows survive provider failure.
2. The early personal OTC branch bypassed the normal retained `stock:<id>` / `v2:detail:<id>` reader. When Yahoo/FinMind failed, valid D1 snapshot history and institutional rows could not reach the main model. Added a SELECT-only reader using existing `readSnapshot` and existing schema/identity/OHLCV/share validators; no new SQL, tables or write capability. Real retained raw bars now reach main candles/history/MA. Never creates adjusted bars or mixes adjustment factors into raw prices.
3. Institutional/valuation/revenue requests used the last price-history date as their request end. They now use their independent latest completed-session anchor. Older retained institutional series has its own explicitly historical `asOf`; its complete windows are historical observations, not current data. Quote date, raw history date and institutional date remain separate.
4. Frontend full-stock validator accepted only trusted bars or quote summaries; a correctly marked readable degraded envelope with no quote/history was rejected before display. Added a separate `isReadableStockResponse` contract; degraded data remains non-chargeable and is not promoted into the trusted/cacheable market-data functions.
5. Removed empty `≈0` tables. OTC periods now show only actual observed data/subtotals and date counts. Unknown entries remain null; a source without any verifiable historical data gets an explicit source-availability explanation, not fictional averages, zeros or interpolated candles. Price-volume alone cannot reveal investor identity. No volume-derived institutional estimate is called actual history.

## Integrity controls

Retained snapshots require exact stock/market, valid dataset/publication flags, ordered positive raw OHLCV, no adjusted-price factors, explicit dated integer institutional shares and consistent totals. Rows from another stock, invalid publication or conflicting values are rejected. Different institutional definitions are selected as independent series; they cannot silently merge. Old raw data retains original price dates and stale provenance. Cached daily-quote construction now preserves fallback/stale/cache metadata. No stale analysis is charged.

No modification to TWSE persistence Writer/checkpoint/lease/publication, formal D1/schema/migration, DB binding, Secret/env, authentication, HMAC or quota-write functions. No Writer/Automation enabled. Existing owner-private audience retained. Source publication baselinev77 commit968d5d7; Lockedv44 commitf29962c.

## Actual evidence and limits

The previous log reader incorrectly searched only `source.message`; the Sites tool returns console fields directly under `source`. This investigation corrected that extraction. Existing native v77 log at2026-11-05T15:14:09.392Z shows `/api/stock-summary?id=6147`, MIS HTTP200 and one verified quote for2026-11-05. Separate `/api/data-status` requests still show TPEx302/OFFICIAL_REDIRECT_ERROR_PAGE. These are not proof of individual historical/FinMind success or failure. Limited errors-only query returned3 events, none proving the cause of an OTC history failure; no403 cause is invented. User-reported722 live OTC quotes are not re-labelled as722 historical or institutional series.

Managed Codex egress still excludes Sites/MIS/Yahoo/FinMind; no repeated blocked network test, proxy or diagnostics route was used. No actual D1 per-stock inventory or mobile Safari acceptance is claimed. Reusing a stored series only works if that real series exists. This release does not make nonexistent60-day histories from722 latest quotes.

## Isolation verification

- Actual product Handler on retained fixture data:80 real-format raw bars +60 canonical institutional days reach Resolver, daily chart and MA60 despite both remote providers403. Original historical date2026-10-30 and newer MIS quote2026-11-05 stay distinct. Full3/5/10/20/30/60 sums use the actual seeded rows. SQLite total_changes unchanged during Handler execution.
- Actual progress-cache replay:60 verified rows recover after remote403 without any stored stock snapshot; no fabricated zero or missing-date fill.
- Reject wrong identity/market, adjusted raw prices, invalid publication and duplicate conflicting day values; different bases do not merge.
- Empty degraded envelope is readable for presentation but still not a trusted stock payload/cache record.
- Source related regressions261/261; focused OTC/retained/cache/calendar/provider tests51/51; Locked related security/Reader tests52/52; both production builds pass. Existing TypeScript Source127/Locked137 unchanged with0 added. Changed-file ESLint0 new diagnostics; diffcheck PASS; shared4 modules byte-identical.

Commands: retained Source regression command atreports/v76-v43/regression-command.sh; `node --test tests/otc-retained-recovery.test.mjs tests/otc-safety-net.test.mjs tests/otc-graceful-etf.test.mjs tests/otc-direct-pipeline.test.mjs tests/otc-live-date-boundary.test.mjs tests/personal-otc-market.test.mjs tests/estimated-otc-heatmap.test.mjs tests/finmind-fundamentals.test.mjs`; Locked command atreports/v76-v43/locked-command.sh; `npm run build`; `npx --no-install tsc --noEmit --pretty false --incremental false`; ESLint JSON delta; `git diff --check`.

All above data counts are synthetic/retained-format isolation evidence, not formal market coverage. Build or deployment success alone does not prove current stock history. Native returned publication receipts are recorded after deployment; formal data and Safari acceptance remain separate.

Rollback: redeploy saved Sourcev77 / Lockedv44, leaving D1 untouched. No data deletion or migration rollback needed or attempted.
