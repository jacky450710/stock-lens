# v72 / v41 main OTC data-path repair

## Reproduced causes

1. The supplementary OTC list was rendered **open above the canvas** when selecting OTC.53 rows displaced the actual main treemap far below the viewport. Removed this duplicate list, retaining the normal all-market stock list below the chart.
2. Official quote timeouts did not match the narrow personal-source fallback error-code gate. Explicit bounded timeout/network/server failures now allow the already authorized alternative providers; official429 remains excluded.
3. The stock quote resolver required canonical=true and rejected MIS live quotes, even though the shared quote schema had validated them. MIS live quotes are accepted with their real canonical=false/type, never relabelled as daily candles.
4. MIS y/reference was discarded if the extra holiday-calendar request failed. A strict MIS-specific, same-stock/same-session y evidence contract now retains reference price and computes change. It does not invent a previous candle date. Yahoo year-range chartPreviousClose remains unsuitable as yesterday's close; an actual dated preceding candle is used.
5. An existing nonempty old OTC publication could prevent a newer MIS watchlist merging. Merge now runs by symbol/date, keeping newer rows and same-date actual amounts. Estimate data is in the main stocks/tiles arrays, not a supplementary list.
6. OTC institutional reads waited on failing dated TPEx requests even when the per-stock FinMind bulk dataset was available. Main stock and chips continuation now use validated per-stock bulk data and the existing Cache API, while each required session/category/share sum remains checked.

## Data/UI contracts

- Main heatmap area remains clearly labelled estimated (latest traded price × shares), including header/status/tooltip. Successful provider state and original official-source failure are distinguished; no claim of complete full-market coverage.
- No bid/ask price is relabelled as a trade, no missing y becomes0%, and no Yahoo range-opening price is relabelled yesterday's close.
- New reference validator is shared byte-for-byte by Source/Locked. No login/HMAC/quota contract changed. Main charts use real validated bars, not flags that bypass OHLCV checks.
- Main stock response carries actual institutionalHistory/datasets/flowAnalysis if the per-stock source succeeds. Secondary revenue/PER/institutional reads use two bounded waves to respect existing provider concurrency. A failed optional source cannot clear valid main candles. Missing corporate-action/quarter-EPS information remains unavailable.
- Existing canonical daily/weekly/monthly chart transformations and MA5/10/20/60 are retained. Price/volume units stay distinct. Main/Reader/client caches have v72 namespaces.

## Offline results

| Command/suite | Result |
|---|---|
| bash /tmp/v67-final-command.sh (same full command in prior v71 report) |258/258 |
| node --test tests/personal-otc-market.test.mjs tests/estimated-otc-heatmap.test.mjs tests/finmind-fundamentals.test.mjs |19/19 |
| Locked related calendar/cache/period/Reader/member/worker/Postgres suites |52/52 |
| node --test /tmp/v67-v37-cross-version.test.mjs (Locked cwd) |18/18 |
| npm run build (Source and Locked) |PASS |
| tsc --noEmit, same installed TypeScript/settings as deployed bases |Source127 / Locked137 existing diagnostics;0 new |
| changed-file ESLint, diagnostic comparison ignoring code-frame locations |0 new; Source116/Locked54 existing errors in changed-file sets remain |
| git diff --check, seven shared-module byte comparisons |PASS |

New end-to-end test calls the actual product API function, serializes JSON, applies actual Resolver and chart code:80 synthetic candles,60 synthetic verified-session institutional days, daily/weekly/monthly bars and MA60. Another test takes MIS y with failed calendar HTTP through main JSON, universe/market filters, proportional layout and actual Canvas drawing commands. These are **isolated synthetic-provider tests**, not formal UI or market-price evidence. Retained official T86/TWSE replay remains separately in the258-regression suite.

The prior v66 cache-string test was updated to assert the new v72 namespace, retaining assertions that incomplete snapshots are not persisted. No failing assertion or validation was removed.

## Production boundary

No SQL, migration, DB binding, environment setting, Secret, membership, HMAC, quota, Writer or Automation modification. No D1 mutation performed. Existing private access is preserved. Publication is authorized by Owner for Sourcev72/Lockedv41; actual deployment receipts and native HTTP evidence are appended to PR73/74 after publication.

Formal stock API results, provider availability, and mobile five-tab rendering are not inferred from these offline results. No browser/Safari control is available in this session. Any blocked direct HTTPS check is reported as a Codex-client restriction, not an upstream TPEx or Sites HTTP result.
