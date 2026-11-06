# Source v81 / Locked v48 candidate acceptance

## Confirmed defects and fixes

1. The existing OTC Yahoo parser discarded `indicators.adjclose`; the OTC history route hardcoded `adjusted:null`. The listed history route had no vendor adjustment supplement when D1 adjusted rows were absent. New `yahoo-adjusted-history.ts` generates matched OHLC using each published adjclose/close ratio, preserves original share volume, hashes raw/adjusted evidence into a revision and uses the existing strict adjusted validator. Missing factors are not guessed as 1. Equal, explicitly supplied adjclose values legitimately produce factor 1. Missing interior factors allow only a verified contiguous suffix. Changed latest anchors, mismatched raw dates/OHLCV, missing adjclose, invalid identities remain rejected. Yahoo vendor adjustments are not described as a complete official corporate-action ledger.

2. Bulk cursor state required identical catalogue order; per-batch memory could also replay old responses. A nonzero partial heatmap did not bypass final-result caches. The scanner now schedules today's missing identifiers first, orders unsuccessfully attempted IDs behind untouched ones, merges validated rows before saving progress, and reads any existing cached search catalogue without new FinMind heatmap HTTP requests. Scan metadata includes missing/current counts. The shared Source/Locked cache policy treats a missing-count>0 heatmap as incomplete. Batch caches are bypassed by the scanner; ordinary single-stock reads keep their limits. 401/403/429/520 and hourly budgets remain protected. No fixed 934-stock completeness assertion is made; the current validated catalogue defines the count.

3. The stock page displayed an unrelated global TPEx health probe instead of the stock's actual provider state. It now displays per-stock raw/adjusted/institutional/valuation/revenue evidence and genuine failure codes. Successful backup data does not inherit the old global TPEx302 error. Other actual provider errors remain visible. FinMind already had bounded last-good and retained snapshot/institutional progress reads; those are preserved rather than fabricating zero activity.

4. A bounded, owner-private Yahoo QuoteSummary valuation fallback is added after FinMind PER fails. It validates symbol/currency/date and maps PE, PB, dividend-yield fraction→percentage and explicitly dated vendor trailing EPS. Summary authentication failures are not retried or bypassed and do not poison Yahoo chart's circuit. Monthly revenue, fiscal financial statements and institutional trading are not derivable from Yahoo growth ratios or chart candles; unavailable real sources still remain unavailable. No unauthorised scraping/proxy is added.

5. Both clients retain six institutional table rows even without observations, using em dashes for missing numbers. Tables use 15px semibold tabular numbers, bold headings, zebra rows, horizontal scrolling on narrow screens, and more space around coverage details. The stock's adjusted status reflects the selected history response rather than stale initial source fields. Existing mobile chart gesture handlers are unchanged.

## Offline evidence

| Suite | Result |
|---|---|
| Source affected regression command | 263/263 |
| Adjustment, scan, provider, fallback, UI and retained adjusted-window suites | 46/46 |
| Locked security/Reader/period/cache/UI regression | 55/55 |
| Source and Locked production build | PASS / PASS |
| TypeScript baseline → candidate | Source127→127; Locked137→137; zero new |
| ESLint changed TS/TSX/MJS files with same dependencies | Source70→70; Locked42→42; zero new |

`source-regression-command.sh` preserves the actual Source command. Focused command:

```sh
node --test tests/v81-yahoo-adjusted.test.mjs tests/v81-fundamentals-status.test.mjs tests/otc-crossday-book.test.mjs tests/personal-otc-market.test.mjs tests/otc-graceful-etf.test.mjs tests/estimated-otc-heatmap.test.mjs tests/mobile-readability.test.mjs tests/adjusted-window.test.mjs tests/adjusted-p0-recovery.test.mjs
```

Both checkouts ran `npm run build`, `npx --no-install tsc --noEmit --pretty false --incremental false`, changed-file ESLint comparisons, and `git diff --check`. Whole-project TypeScript/lint are not green. Normalized TypeScript diagnostic identities, not just totals, are compared against Source7af9324 / Locked174ec20. Existing retained official fixtures and newly synthetic failure/adjustment scenarios are explicitly separate.

New offline acceptance includes synthetic 242-row vendor adjustment OHLC, explicit factor1, null/missing factors, unchanged volume, daily/week/month chart selection, actual Source2330/1303 history responses against matching SELECT-only raw fixtures, adjusted arrays surviving real signed Source→Locked modules, and fresh-module Cache API replay300→600→890 without restarting already-current identifiers. Saturday/early-morning scans use the most recent eligible trading date: the new replay retains244 Friday rows and grows to544 on Saturday instead of resetting all records as missing. The 890 figure belongs to the source-controlled test catalogue, not proof of production market completeness.

## Safety and limits

No SQL/schema/migration, DB binding, native persistence core, Worker routes, membership, HMAC, quota, environment/Secret or Automation changes. Source stays Revision23 with DB; Locked stays Revision4 without DB. Writer is not enabled. The D1 SELECT-only and signed Reader regression checks remain intact. No D1 write/migration operation was issued; archive migration arrays remain empty. This is not a platform pending-migration or backup certification.

Cache API is temporary/best-effort, not D1 persistence or cross-isolate atomic storage. New cache read/write audit events expose hits/misses/failures without data bodies or identities. 403/429 cannot be made successful by inference or unlimited retry.

Production stock-specific adjusted counts, final heatmap population, FinMind/Yahoo availability and iPhone/Safari visual acceptance require real Runtime evidence. No supported browser/request executor is available here; local mocks and SSR contract checks are not formal website verification. Native deployment receipts and sanitized post-deployment Worker events will be recorded separately. No claim of guaranteed complete fundamentals or all-stock adjusted availability is made without data.
