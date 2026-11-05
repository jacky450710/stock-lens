# Source v79 / Locked v46 — mobile readability only

## Confirmed layout causes

- OTC institutional card had no body padding on the base `.panel`. Its table used6 columns including coverage, with a repeated lots unit per value; the global `th,td` rule forced12px16px padding via!important. Global `main td/th` also set body font directly, preventing a table font-size change from reaching cells.
- Data-status definition lists used auto-fit columns with minimum145px. Long source labels/URLs and ungrouped counts could wrap Chinese suffixes independently.
- Main bottom padding was overwritten by a production rule without safe-area allowance. The fixed dock is portalled tobody, so `.premium-production .mobile-dock` overrides cannot reach it. Fixed header/dock heights and sticky top0 leave no explicit safe-area/scroll-anchor allowance.

## UI-only changes

1. Five-column main table: period + foreign/trust/dealer/total. One `單位：張` heading, no per-cell unit; same existing institutionalLots/formatInstitutionalLotValue calculation, signed integer thousands and red-positive/green-negative classes. Coverage is preserved under a separate details section. Cells nowrap/tabular/right-aligned; fixed44px minimum period;13px mobile/14px desktop;360px minimum table width with accessible native horizontal scrolling inside the card at narrow widths. No forced squeezing/wrapping into two-line rows. Scoped!important is required to defeat the existing global!important padding; cell font explicitly inherits the table font.
2. Card padding16px; institution continuation controls/status get14px16px16px padding. Existing continuation logic unchanged.
3. Data-status dates/counts and `個股備援` are atomic spans. Mobile grid uses76px labels plus minmax(0,1fr) values, while count groups can wrap as whole groups. Official URLs remain accessible links under a short label/title and ellipsis guard; long remaining error text can wrap without expanding the page.
4. Main reserves112px + bottom safe-area, top padding max(12px,top safe-area). Body-portalled dock has auto height/min76px and safe bottom offset. Sticky detail tabs use top-safe-area+8px/z30, below dockz100. Anchors have top/bottom scroll margins; header and quote/date/refresh controls use automatic heights and line spacing. Detail-tab anchor scrolling now uses scrollIntoView so the CSS safe-area scroll margin is honored; the former absolute window.scrollTo ignored it. Existing candle touch/pointer/zoom/crosshair handlers untouched.

Runtime source change files ONLY: app/layout.tsx(CSS import), newapp/mobile-readability.css, components/stock/otc-fallback-panels.tsx and market-data-status.tsx, plus the stock-home tab-anchor scroll call. Shared4 UI assets byte-identical. All lib/,worker/,app/api/,drizzle-v2/,scripts/,.openai/,supabase tracked file hashes unchanged relative tov78/v45. No provider, data calculation, cache, Reader/HMAC, member/quota, D1/schema/migration, environment/Secret, Writer/Automation change.

## Verification and limits

- `node --test tests/mobile-readability.test.mjs`:3/3. Static markup checks5 columns, one unit, unbroken3日/+6,918/-103,056/+259, signed classes, separate coverage, immutable input data, atomic1249筆/722筆/個股備援, accessible compact sourceURL. CSS assertions check inherited cellfont/important override, nowrap, padding, scroll/safe-area rules.
- Related UI command: `node --test tests/mobile-readability.test.mjs tests/otc-safety-net.test.mjs tests/market-heatmap.test.mjs tests/fund-health-beta.test.mjs tests/stock-tabs-peer-pe.test.mjs tests/stock-visuals.test.mjs tests/chart-presentation-regression.test.mjs`:64/68. The same4 failures reproduce on exactv78 code (6e6c104 receipt-only descendant of deployedd77c69b): outdated tab-order/default assertion; industry classification assertion; EPS/PE/peer-range assertion; obsolete SevenAspects/InstitutionalChart placement regex. No new failure, no assertion loosened or unrelated product logic changed. This is not an all-green suite.
- Source and Locked `npm run build`:PASS. `npx --no-install tsc --noEmit --pretty false --incremental false`:existing127/137, new0, full-project typecheck still nonzero. Changed-file ESLint JSON diff:new0 errors/warnings. `git diff --check`:PASS. Logs attached.
- No supported browser/cua_repl or preview route available. **375–430px iPhone/Safari visual verification NOT_TESTED.** Static markup/CSS checks and build do not prove actual viewport rendering; no simulated screenshots supplied. Native publication can verify deployment only. Frontend values and recent trusted data dates stay unchanged.

## Release

Owner authorized v79/v46 publication after checks. Preserve both owner-private audiences and environment revisions23/4. Do not enable Writer/Automation or issue any database query/mutation. Native returned publication receipts are recorded separately. Roll back by deploying saved Sourcev78 / Lockedv45; no database rollback or data rewrite required.
