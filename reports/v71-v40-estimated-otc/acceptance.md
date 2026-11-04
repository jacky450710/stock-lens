# v71 / v40 estimated OTC heatmap and independent stock datasets

Owner authorization: explicitly permits close/latest-price × share volume as a labelled visual estimate. Both Sites remain owner-private for personal noncommercial research. No source is relabelled as TPEx; official TPEx failures remain separately reported.

## Changes

- Convert validated MIS/Yahoo quotes into presentation-only estimated turnover rows. Never persist estimated amounts as actual turnover, replace a same-date actual amount, or overwrite newer data. Label header, status, tooltip and amount with estimated/≈. Existing up-red/down-green/flat-neutral/unknown-gray colors remain.
- MIS observes at most 100 catalogue identities in five batches of20, concurrency2, bounded launch budget and existing upstream rate/deadline/body guards. This is a partial watchlist, never full-market coverage.
- MIS y is dated using the existing verified official session calendar. Yahoo uses the actual preceding dated candle; chartPreviousClose is not treated as yesterday's close. Missing references stay unavailable.
- Run OTC watchlist I/O alongside official reads; skip redundant old empty-snapshot reconstruction. Quotes/history/technical analysis can return before optional revenue/financial/institutional requests. Pending core analyses are not chargeable. Existing secondary path completes optional datasets and can reuse only error-free bounded enrichment; no membership/quota decision is cached.
- FinMind per-stock MonthRevenue/PER fallback preserves real dates, TWD/share units and null unavailable EPS/report periods. Empty or partial data never becomes full history. Provider403/429 remains a stop/cooldown condition.
- Chips panel may start historical read from a quote-date query anchor when institutional data is empty. This does not assign the quote date to institutional records. Shared UI/filters/period logic are byte-identical; client/Locked Reader cache keys advance tov71.

## Offline evidence (synthetic HTTP responses unless explicitly labelled retained)

| Command | Result |
|---|---|
| bash /tmp/v67-final-command.sh (complete command retained below) |257/257; includes retained official T86 60-session replay and TWSE/TPEx/Reader regression |
| node --test tests/personal-otc-market.test.mjs tests/estimated-otc-heatmap.test.mjs tests/finmind-fundamentals.test.mjs |16/16 before added transport case; transport case separately passed below |
| STOCK_LENS_LOCKED_CHECKOUT=... node --test tests/market-source-locked-integration.test.mjs tests/finmind-fundamentals.test.mjs |9/9; actual signed Source/Locked code with synthetic HTTP, estimate amount/date/reference preserved; zero isolated DB mutations |
| Locked related calendar/cache/period/Reader/member/fail-closed/worker/Postgres/v67 suites |52/52 |
| node --test /tmp/v67-v37-cross-version.test.mjs (Locked cwd) |18/18 existing signed Reader/member/quota cross-version checks |
| Locked node --test tests/market-heatmap.test.mjs |2/2 |
| npm run build (both checkouts) |PASS |
| npx --no-install tsc --noEmit --pretty false --incremental false |Source127 / Locked137 existing diagnostics,0 newly introduced; not whole-project typecheck PASS |
| changed-file ESLint, same installed version/settings and deployed base worktrees |Source77 / Locked34 existing errors;0 new normalized diagnostics; not whole-project lint PASS |
| git diff --check; shared module byte comparisons; SQL/binding/schema/environment diff |PASS;0 migrations/config changes |

Compressed raw outputs accompany this report. Existing source-code-string assertion was updated to assert the quote-date anchor contract, retaining all actual 60-session/period checks. No validation was weakened.

## Formal evidence boundary

Before this release, the native v70 Worker logged actual FinMind6173 HTTP200/API200,257 dated daily records 2025-09-30..2026-11-04. Owner reported20/50 MIS OTC quotes. Those are prior-version facts, not proof of v71 rendering.

No browser/Safari control is available in this tool session. Desktop/iPhone canvas and five-tab rendering remain NOT_VERIFIED until actual formal browser evidence exists. Native deployment metadata and fresh Worker logs will be recorded separately after publication; deployment success alone is not market-data success. Actual new fundamentals availability and100-stock coverage depend on upstream responses and are not claimed by these offline tests.

D1/Secrets/Writer/Automation/membership/HMAC unchanged. No SQL or hosting binding changes, no D1 writes or migrations performed. Existing enabled private personal-data routes remain private. Frozen PR62 untouched.

## Regression command

```sh
STOCK_LENS_LOCKED_CHECKOUT=/workspace/work/locked-institutional-cache-continuation node --test tests/institutional-progress-cache.test.mjs tests/institutional-reader-integrity.test.mjs tests/institutional-recovery.test.mjs tests/institutional-periods.test.mjs tests/institutional-history-completion.test.mjs tests/tpex-resume-integer.test.mjs tests/official-analysis-datasets.test.mjs tests/flow-analysis.test.mjs tests/fund-health-beta.test.mjs tests/institutional.test.mjs tests/institutional-anomaly.test.mjs tests/institutional-resonance.test.mjs tests/tpex-round1-recovery.test.mjs tests/tpex-provider-wiring.test.mjs tests/tpex-request-headers.test.mjs tests/tpex-header-experiment.test.mjs tests/official-online-market.test.mjs tests/twse-crossday-reference.test.mjs tests/otc-change-reference.test.mjs tests/data-integrity.test.mjs tests/market-daily.test.mjs tests/source-market-repairs.test.mjs tests/market-source-locked-integration.test.mjs tests/market-reader-source.test.mjs tests/market-reader-etf-readonly.test.mjs tests/institutional-cache-stall.test.mjs tests/tpex-production-headers.test.mjs tests/calendar-heatmap-recovery.test.mjs tests/institutional-calendar-transition.test.mjs tests/v65-history-redirect-recovery.test.mjs tests/tpex-v66-fallback-cache.test.mjs tests/institutional-v67-state.test.mjs tests/personal-finmind.test.mjs
```
