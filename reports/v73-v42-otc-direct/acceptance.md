# Sourcev73 / Lockedv42 — dedicated OTC stock pipeline

## Confirmed facts and defects

The deployed source-controlled catalogue already contains890 four-digit OTC identities out of2143 total identities, including6173/6274/8069/8299/3529/8086. The67-row heatmap was a validated price subset, not the total searchable catalogue. The failure must not be described as only67 identities being known.

The old stock resource still waited for TPEx and retained-D1 reconstruction, while quote, raw history and optional enrichment followed different routes. The replacement is an early, private-Source-only OTC branch shared by product requests and the signed Reader. It does not invoke www.tpex.org.tw or the old persistence pipeline for OTC stock/summary/quote/history/institutional/revenue reads. Official adapters remain in the repository; TWSE keeps its previous routes.

## Implementation

- `personal-otc-stock.ts`: MIS quote + Yahoo1y `.TWO` history, FinMind daily-range fallback. One validated complete price basis populates main `bars/candles/history`, shared rawPrice/technical datasets and the existing chart/Resolver. Optional datasets cannot erase K-lines. No forged adjusted history.
- Per-stock FinMind institutional range is160calendar days (not60calendar days), filtered to60 verified sessions with actual foreign/trust/dealer-self+hedging share records and exact totals. Missing dates/categories remain partial; no0fabrication. No60daily HTTP loop.
- PER and24-month revenue use the same main analysis request, bounded concurrency2. Existing401/403/429 cooldown protections remain. FinMind local request ceiling is90/hour/isolate, with verified dataset caches, not an assertion of provider quota or guaranteed403avoidance. Partial whole analyses are not cached as finished.
- Heatmap no longer invokes FinMind quote seeding/observed-subset data; data-status no longer uses the FinMind valuation fallback. A single6h-bounded TaiwanStockInfo identity refresh is reserved for catalogue discovery, never a per-heatmap/per-stock-universe loop. MIS price batches cover at most240candidates per bounded request, with independent MIS/Yahoo request budgets; missing trades remain unavailable.
- `stock-universe.ts` retains existing identities and accepts validated TaiwanStockInfo identities; never silently switches known TWSE/OTC market identity. Unknown user-entered four-digit codes can use a bounded MIS OTC identity probe if the info source is unavailable. New identities cross only authenticated, verified Source signatures into Locked's registry.
- Source/Locked shared registry/history validation/client cache modules are identical. Locked keeps16s normal Reader requests and a bounded24s OTC stock/secondary allowance. Signature, login, entitlement and credit checks remain after response validation. No member or quota cache added.

## Offline evidence

| Suite/command | Result |
|---|---|
| bash /tmp/v67-final-command.sh; complete unchanged suite list retained in prior release report |259/259 |
| node --test tests/otc-direct-pipeline.test.mjs tests/personal-otc-market.test.mjs tests/estimated-otc-heatmap.test.mjs tests/finmind-fundamentals.test.mjs |24/24 |
| node --test tests/personal-finmind.test.mjs tests/otc-direct-pipeline.test.mjs (after rate-budget adjustment) |12/12 |
| Locked52 related Reader/member/worker/calendar/cache/period/Postgres tests |52/52 |
| node --test /tmp/v67-v37-cross-version.test.mjs (Lockedcwd) |18/18 |
| npm run build, both candidates |PASS |
| npx --no-install tsc --noEmit --pretty false --incremental false |Source127 / Locked137 existing diagnostics;0new |
| changed-file ESLint vs exact deployed bases |Source59 / Locked17 existing errors;0new diagnostics |
| git diff --check; shared registry/history/client module byte comparison |PASS |

New main API tests cover6173,6274 and8086 (outside the old100-candidate watchlist), each with126 synthetic OHLCV bars,60 synthetic session-verified institutional rows, all3/5/10/20/30/60 totals,24synthetic revenue months and valuation; actual Resolver/day-week-month/MA60 code is exercised. The unknown9998identity fixture is explicitly synthetic. Another test verifies the actual HMAC implementation carries the main bars and60institutional rows with0isolated DB mutations. These are NOT real market or Sites Runtime claims.

Legacy signed quote/summary regression mocks were updated to supply MIS quotes under the newly requested primary-provider contract. Identity/date/price/change, rejected auth and zero-DB-mutation assertions remain; source-method assertions now describe MIS-y rather than falsely claiming TPEx. Original official TPEx parser/fallback/302/403/429 tests remain.

## Formal boundary and safety

No SQL/schema/migration/DB binding/environment/Secret changes, no formal D1 mutation, no Writer/Automation enablement, no PR merge. Frozen PR62 unchanged. Native publication receipts and formal API/log outcomes are appended to PR73/74 after deployment.

The attached Codex environment has an enforced restricted egress policy (confirmed current spec1291) that excludes both hosted Site domains. Reading Sites Worker logs does not itself trigger stock requests; native publication screenshots visit the homepage, not individual stocks. No request/result outside Sites is misrepresented as a formal stock API result. No proxy bypass, foreign worker, new service or fake background probe is introduced. Formal6173/6274/8086 main API counters must be separately evidenced before claiming runtime success.
