# TPEx 403 bounded fallback acceptance — 2026-10-30

SITES_RUNTIME_NOT_TESTED / BLOCKED_PRODUCTION_SAFETY.
PR #70 HEAD on arrival: e5f05e13630bed3a7fda3a157641e80912587cb3; contains 1546e45467dc2fac3772bb309b9f4f07f432dffc and e5f05e1, plus credential-URL protection 686e217 / 82f4f88. Draft remains unmerged. No external market HTTP request or production operation performed.

## Code review

`lib/official-online-market.ts` changes only the price:TPEx catch eligibility: OFFICIAL_REDIRECT_ERROR_PAGE or OFFICIAL_ONLINE_HTTP_403. Fixed fallback is `https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes`. The fallback call is outside the primary try/catch, so failure does not recursively retry it. HTTP429, network/timeout, and JSON/schema errors do not match. Shared redirect helper may follow one allowed same-origin non-error redirect as before; an error-page redirect is never followed. Existing separate dated-reference enrichment remains unchanged and is not another retry of the primary price endpoint.

Validated fallback uses the original streaming parser, date/count/OHLCV/official Change validators, hash and monotonic-date publication gate. Header defaults, TWSE branches, PR69 cross-day logic, histories, Writer, schema, hosting and Locked code are unchanged. A successful HTTP200 alone is insufficient.

## Necessary test correction

The existing test `actual provider retains 403/429 and does not fall back` in `tests/tpex-provider-wiring.test.mjs` expected one request for both statuses. Its 403 expectation is obsolete under the explicitly requested new behavior. Initial full run reproduced exactly that failure (2 versus 1 request). Updated name/assertion to require two for 403 and one for 429. No runtime fix needed.

Added two regression cases to `tests/tpex-round1-recovery.test.mjs`: 403 fallback HTML/wrong-date/malformed-JSON/invalid-OHLC must not publish; primary ordinary network/malformed JSON must never invoke fallback. No parser/integrity relaxation.

## Exact commands / evidence

R (final related regression, 138 PASS / 0 FAIL):
```
node --test tests/tpex-round1-recovery.test.mjs tests/tpex-resume-integer.test.mjs tests/tpex-provider-wiring.test.mjs tests/tpex-request-headers.test.mjs tests/tpex-header-experiment.test.mjs tests/official-online-market.test.mjs tests/twse-crossday-reference.test.mjs tests/otc-change-reference.test.mjs tests/data-integrity.test.mjs tests/market-daily.test.mjs tests/institutional.test.mjs tests/institutional-history-completion.test.mjs tests/source-market-repairs.test.mjs
```

L (10 PASS / 0 FAIL):
```
STOCK_LENS_LOCKED_CHECKOUT=/workspace/work/locked-adjusted-chart-evidence node --test tests/market-source-locked-integration.test.mjs tests/market-reader-source.test.mjs tests/market-reader-etf-readonly.test.mjs
```

| Acceptance item | Result | Command / evidence |
|---|---|---|
| TPEx403 official fallback | PASS offline | R: primary403 → fixed fallback → retained three-stock payload validated |
| TPEx302 official fallback | PASS offline | R: /errors not followed; existing daily-close fallback validated |
| TPEx429 no extra retry | PASS offline | R: exactly one price request |
| Both endpoints fail | PASS offline | R: exactly two on403, no publication or fake success |
| TPEx date / quote validation | PASS offline | R: future/mixed/regressed date, malformed body, invalid OHLC, units and reference checks |
| TWSE cross-day | PASS offline | R: retained 10/20→21→22, sample pairing, repeat/failure/cache/holiday boundaries |
| TPEx histories / institutions | PASS affected cases | R: monthly identity/units, history completion and accounting/fallback cases; five pre-existing period-test failures separately below |
| Source/Locked compatibility | PASS isolated | L: actual Source and Locked candidate, Reader/HMAC and ETF read-only guards |
| Legacy / Browser-compatible | PASS isolated | R: five routes, opt-in transport, TWSE passthrough and cache isolation |
| Production Build | PASS | `npm run build`, exit0, vinext Build complete |
| TypeScript new diagnostics | 0 | command below; baseline127 and candidate127, exact normalized diagnostics equal |
| Lint new errors/warnings | 0 / 0 | `npm run lint` baseline and candidate1674 errors/197 warnings |
| Diff whitespace | PASS | `git diff --check` |
| Sites Runtime | NOT_TESTED | no deployment / diagnostic activation / real HTTP |

Typecheck was executed both with requested default incremental settings and with identical explicit clean settings on the baseline and candidate:
```
bash scripts/sites-env.sh -- npx --no-install tsc --noEmit --pretty false
bash scripts/sites-env.sh -- npx --no-install tsc --noEmit --pretty false --incremental false
```
Both clean comparisons exit2 with127 diagnostics. Baseline is detached 82f4f88, immediately before the two403 commits; dependencies use the same node_modules (Node24.19.0, TypeScript5.9.3, ESLint9.39.4). Lint exits1 before and after; these existing issues remain unresolved. Build success does not convert typecheck/lint to PASS.

## Pre-existing related failures, not hidden

Initial broad run: 142 tests,136pass,6fail. One was the obsolete403 wiring expectation, now corrected. The other five are all reproduced unchanged by `node --test tests/institutional-periods.test.mjs` at baseline82f4f88 (1pass/5fail) and candidate:

1. `four periods require separate calendar and sum raw shares before display`: old synthetic rows omit required `total`; current validated periods require total/accounting and also include60days while fixture has30. Expected complete=true is incompatible with current contract.
2–5. `1101`, `2308`, `2330`, `6488`: `current/saved canonical evidence displays four honest unavailable periods in lots` each expects obsolete exact text `N日法人資料不足`; current component uses a per-period header plus complete/coverage/unavailable status. All fail that text assertion.

These files and product behavior were not modified by403 fix. They remain outstanding; no global full-suite green claim. They are excluded only from the final targeted green rerun, not from this acceptance record. Initial lint additionally observed generated `tests/.period-test.mjs` (1677errors/198warnings); removing that test-generated untracked artifact in both checkouts restored the clean baseline/candidate1674/197. No tracked product file was removed.

## Evidence boundaries / future gate

Retained actual payload: only selected6173/6274/3105 rows dated2026-10-22; not complete OTC universe. Mock403/302/429/HTTP200 and synthetic monthly/institutional/fault tests are explicitly offline. No proof of current TPEx endpoint reachability, accepted headers, full-market coverage or public website recovery.

PR70 is ready for subsequent specifically authorized Runtime evaluation of this bounded fallback, subject to existing unresolved static/baseline test risks and platform safety gate. It is not production-ready approval. Require true Sites origin/HTTP status/location/content-type/body/hash/date, full provider validation and coverage, actual Source/Locked readback. Existing D1 backup/restore/migration safety evidence is still required for any deployment that can affect formal DB. No bypass, retry expansion, secret change, Writer or Automation enablement.

Rollback this acceptance-test commit to restore e5f05e1 tests/report state; to withdraw the403 behavior also revert1546e45 and its associated tests. No DB/config rollback required because none was changed.
