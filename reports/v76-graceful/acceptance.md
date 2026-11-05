# Source v76 / Locked v43 graceful read release

## Reproduced defects and fixes

- OTC main detail awaited `trustedAnalysisHistory(await history())` before keeping an independent MIS quote. Two history failures aborted the entire API. The handler now returns an explicit non-chargeable degraded envelope: verified quote if available, real bars if present (including short histories), independent institutional/valuation/revenue results, and per-dataset errors. Missing histories remain empty with a chart status; bid/ask references are never fabricated candles. No data is invented when all sources fail.
- Locked validates an exact OTC-only degraded schema and completed-session entitlement while preserving the original signed transport, authentication and quota rules. A degraded POST cannot call the credit mutation. Invalid stock identity, malformed daily bars, unsafe date, or chargeable degraded response is rejected. Source and Locked share the same degraded validator.
- Missing FinMind institutional rows are **not evidence of zero trading**. Existing explicit provider buy=0/sell=0 groups remain valid zeros; absent/failed/uncovered dates remain missing and cannot make 60/60. No zero-fill was implemented for an empty/denied dataset.
- MIS universe no longer stops at240. All retained ordinary OTC identities are eligible; batches of25, concurrency2, 4.5s scheduling budget, original fetch/body limits and shared401/403/429 stop remain. A bounded10min Cache API cursor/quote set carries progress across reloads; newer dated records cannot be replaced by older ones. Catalogue currently contains890 retained OTC identities; a successful existing TaiwanStockInfo refresh can add validated identities. Neither number proves current quote coverage or an exchange-certified current universe. No FinMind per-stock scan for the heatmap.
- ETF `Promise.all` coupling formerly let one holdings failure reject the whole endpoint. Holdings and official disclosures now fail independently. Explicit homepage `view` requests additionally receive a separate four-fund (0050/0056/00878/00919) TWSE monthly-close observation:5-session raw price return and date-aligned relative strength versus0050. This is labelled price observation, **not holdings buying/resonance or adjusted total return**. Original holdings/corporate-action ranking gates remain intact. Snapshot-only internal readers do not unexpectedly start provider I/O.
- ETF observation has independent in-memory cache,2-worker concurrency,3s HTTP deadline,150KB bound, identity/month/field/date/positive-price checks,2min error cooldown and at most72h last-verified fallback. If no trustworthy prices exist, four explicit unavailable rows and a retry state render; no fake returns or blank area.
- Previous v76 candidate mixed-date fix is retained: live MIS date independent of TWSE completed date; indicative references visibly labelled; completed daily validator unchanged.

## Verification

| Check | Result |
|---|---|
| Source related regression command from `reports/v76-v43/regression-command.sh` |261/261 |
| Focused OTC/date/ETF-model tests (command below) |37/37 |
| Locked related regression `reports/v76-v43/locked-command.sh` |52/52 |
| Actual signed Source→Locked degraded1796 POST |PASS, preserved quote and missing reason, no credit mutation; included in261 |
| Synthetic full-retained-universe replay |890 identities,36 bounded MIS batches, no FinMind requests; not live market evidence |
| Source/Locked shared nine modules |byte-identical, hashes attached |
| Existing extended `tests/etf-universe.test.mjs` |OBSOLETE_WRITE_CONTRACT: same failure on deployed v75 baseline `SOURCE_DIAGNOSTIC_WRITE_BLOCKED` during legacy synthetic publish; no Writer re-enabled. Not a new regression and not marked PASS. |

Focused command:
`node --test tests/otc-graceful-etf.test.mjs tests/otc-direct-pipeline.test.mjs tests/otc-live-date-boundary.test.mjs tests/personal-otc-market.test.mjs tests/estimated-otc-heatmap.test.mjs tests/finmind-fundamentals.test.mjs tests/etf-model.test.mjs`

Actual modified code is isolated to OTC reading, guarded degraded Reader contract, bounded MIS read/cache, ETF read-only observation and corresponding UI/tests. No SQL, schema, hosting/bindings, environment/Secret, original persistence Writer/lease/checkpoint/publication, member authentication or credit-write functions changed. No D1 mutation, migration, Writer or Automation execution authorized by this release.

## Release and acceptance distinction

This request explicitly authorizes publishing the tested graceful release, superseding the previous request's real-network-before-deploy gate. Production audience remains owner-private. Source baselinev75 and Locked baselinev42. Build/type/lint results and returned native deployment receipts will be recorded separately; no formal result is assumed here.

Unit/API/HMAC/390px layout tests use synthetic or retained official fixtures and isolated bindings. They are not a true Safari/browser test or a live completeness claim. Current managed network policy excludes hosted chatgpt.site/MIS/Yahoo/FinMind; no proxy bypass or repeat blocked provider test is used. Native successful deployment proves publication, not current market datasets. Formal stock/ETF/multi-market coverage remains PENDING unless a native Runtime log directly verifies it.
