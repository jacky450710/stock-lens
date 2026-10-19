# Premium Locked — existing-code integration (local only)

Base: Phase 2B `b36f54b624551f09515cf4e039583b592b826b02`, containing
Locked v20 `a4c2f91e4b4a656db2b9d9d6ee8ffc6f3085bf9b` and Phase 2A
`7c26f0f416e6831e0ae0adea7d72bf3c76dd0d73`.
Compared against Unlocked v23 `8f2276a4461745c0848946de0313b253ef77deac`.
Branch: `feature/premium-locked-existing-integration`.

## Actual integration, without rebuilding UI

The three production-file changes are exact copies of the corresponding v23
files. No Unlocked route, Worker, member component, authentication behavior,
Email Admin bootstrap, migration, writer, export endpoint or deployment manifest
was transplanted.

| Runtime file | Change |
| --- | --- |
| `components/stock/stock-home.tsx` | Use the existing intraday error presenter for source failures/stale cache. Existing Locked navigation and stock-loading flow retained. |
| `preview/midnight-f1.tsx` | Use the same presenter in the actual decision/F1 component. Shared CDP summary and chart remain wired in. |
| `lib/intraday-candles.ts` | Existing v23 parser validation: provider error classification, allowed symbol/market, empty response, array lengths and integer timestamps. Canonicalize timestamps before ordering; reject fractional milliseconds. No OHLCV/MA/CDP calculation or source change. |

Already identical to v23: heatmap one-tap renderer and full-universe filtering;
CandleChart, ResonanceChart, CdpHourSummaryCard and compact IntradayChartStatus;
CDP/MA/analysis engine, raw/adjusted chart state, global theme, source adapters,
Yahoo/Fugle cooldown/contract policy, chart presentation and client dedup cache.
18 representative shared files and all 3 ported files have SHA-256 assertions in
`tests/locked-existing-integration-evidence.json`. No visual redesign is present.

Actual paths checked:
- StockHome → MarketHub → MarketHeatmap.pickStock → onPick → existing guarded
  stock load. No `heatmap-picked` intermediate card; one analysis node reused.
- StockHome decision → MidnightF1 → summarizeCdpHour → CdpHourSummaryCard and
  lazy ResonanceChart → CandleChart. Summary inherits the site's theme.
- Technical hour60 → IntradayChartStatus + CandleChart; daily/weekly/monthly and
  raw/adjusted paths remain unchanged.

## Security and membership preservation

56 API/auth/Worker/member UI/schema/transport/manifest/planning files are
byte-for-byte identical to Phase 2B, enforced by the evidence test. All 22
concrete `app/api/**/route.ts` files still use `withLockedApi`. Worker preflight,
source-controlled Locked artifact identity, strict locked/unlocked/invalid parser,
private/no-store responses, UUID-based administrator provisioning, original
Session/CSRF behavior and atomic quota SQL remain unchanged.

All member tests use synthetic accounts and isolated in-memory SQLite populated
from the existing local migration files. No migration ran remotely. Refusals are
checked against SQLite `total_changes`, DB-prepare counters and upstream counters.
Registration/login, five credits, expired/forged Session, zero quota, non-admin,
forged admin headers, same-date duplicate charging and concurrent final-credit
consumption are exercised by the existing safety/ledger/admin suites.

Actual Source integration test uses the unmodified membership guard and Reader,
with a process-local HTTP substitute. Anonymous/forged requests cause no upstream
call or write; an authenticated request reads one approved Source response and
publishes only the synthetic local intraday cache; the next read uses that cache;
credits remain five. No real dispatch credential or Source request was used.

## Re-run evidence

- Final focused suite: **190/190 pass** across 16 files; additionally actual
  protected Source/local cache suite: **4/4 pass**. Total **194 pass, 0 fail**.
- Browser: current branch's actual LockedGate and StockHome bundled from the
  existing fixture harness, 390/430/1440, light/dark; one-tap selection, duplicate
  suppression, same analysis node, latest-selection-wins, theme inheritance,
  industry controls and anonymous member gate pass. Zero browser exceptions and
  zero real external requests. Fixtures include synthetic intraday candles.
- Production build: `npm run build` **pass**, local artifact only.
- Typecheck: Phase 2B and integration both **145 errors**; normalized diagnostics
  (ignoring shifted line/column numbers) identical. **0 new diagnostics**.
  Overall typecheck is NOT clean; no claim of full-project test success.
- `git diff --check`: pass.
- React review: the two TSX changes add only a pure existing error presenter;
  no new hooks, subscriptions, timers, request paths or theme state.

Reproduction:

```sh
node --test tests/locked-existing-integration.test.mjs tests/locked-fail-closed.test.mjs tests/locked-worker-boundary.test.mjs tests/locked-home-boundary.test.mjs tests/locked-phase2b-plan.test.mjs tests/locked-phase2b-ledger.test.mjs tests/premium-admin.test.mjs tests/premium-shared-60m-display.test.mjs tests/premium-v28.test.mjs tests/cdp-hour-summary.test.mjs tests/market-heatmap.test.mjs tests/premium-v26-locked.test.mjs tests/intraday-chart-presentation.test.mjs tests/chart-presentation-regression.test.mjs tests/fugle-60m.test.mjs tests/fugle-429-fallback.test.mjs
node --test tests/locked-existing-source.test.mjs
node scripts/build-locked-integration-preview.mjs
UI_PREVIEW_HTML=work/locked-existing-integration-preview.html node tests/one-tap-browser.mjs --locked
node node_modules/typescript/bin/tsc --noEmit --incremental false
npm run build
```

Old Fugle tests had stale `redirect: error` expectations and Unlocked-mode/no-login
route setups. Test-only changes now check `manual` redirect and real synthetic
Locked sessions; the explicit anonymous case still denies access. The fallback
unit suite clearly labels its admission stub; the separate actual guard/SQLite
and Source suites provide security evidence. No guard was bypassed in production.
The UI browser test now accepts an explicit local artifact path to avoid testing
an old prebuilt HTML instead of current branch components.

## New Site dependencies and unresolved gates

**Not deployment-ready.** Root hosting manifest deliberately remains the old
Locked manifest, unchanged as security evidence. It must NOT be deployed to a
new site or the Probe. A later authorized stage needs its own exact Site manifest.
Phase 2B deployment eligibility remains false.

1. Probe D1 identity/isolation is unverified; it cannot host full membership yet.
2. Cross-Site reuse of the original member database/single ledger is unproven.
   Do not copy members, credentials or credits, and do not represent a test ledger
   as the original ledger. Formal backup/restore evidence remains unresolved.
3. Existing Source readers bind the original Locked ID to the approved Source
   URL/ID and dispatch/signature checks. A new Site needs separately reviewed,
   exact identity authorization on both ends. No wildcard grants or ID changes
   were made. Source tokens remain server-only.
4. New-domain sessions require supported re-login, same-origin/CSRF verification
   and proof of one authoritative quota ledger; synthetic tests do not prove
   actual hosted D1 concurrency or cross-domain session behavior.
5. Formal credentials/contract flags and production Source/runtime behavior were
   not inspected or changed. New-site publish/storage capability still requires
   its own acceptance. Private no-storage Probe success proves neither D1
   isolation nor full Locked readiness.
6. Existing 145 type errors remain technical debt; current targeted changes add
   none. Historical Unlocked-only test files were not treated as a full Locked
   acceptance suite.

No Site deployment, formal API, real member DB, Secret, Cron, Writer or schedule
operation occurred. Probe remains unchanged by this task. Revert this integration
commit/close its Draft PR to discard local integration; no database rollback is
needed because no remote data was touched. This is not authorization for Phase 2C
or any production cutover.
