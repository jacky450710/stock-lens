# TPEx test-only provider wiring, 2026-10-30

Base: 88d5333deaf232c2c7c792eb6573446fb32707ac, PR #70.
SITES_RUNTIME_NOT_TESTED / BLOCKED_PRODUCTION_SAFETY.

## Finding and minimal change

The base exposes transport injection in `fetchOfficialJson` and `createOfficialPublicReader`. Its end-to-end online quote test replaces global fetch; monthly-history and institutional call sites do not expose a public transport parameter. Therefore the previous base did not yet demonstrate explicit, instance-isolated DI through all five actual provider paths.

Added only a test harness and tests, no product-code changes. `tests/tpex-provider-experiment.mjs` bundles actual provider modules with virtual import adapters that pass the explicit transport into the existing low-level helpers. It does not rewrite the provider source or install a route. Each bundle has independent provider and public-reader caches. Mock Cloudflare env is empty; no DB is supplied. Tests reject any un-injected native fetch, so accidentally unconnected network work fails instead of making a real request.

## Call chains

Both variants: `tpexProviderExperiment(injectedWire, {enabled:true, strategy})`, where strategy is `legacy` or `browser-compatible`. No enabling options means legacy passthrough. The production graph does not import the harness.

- Mainboard quotes: actual `officialOnline('price','TPEx')` → actual JSON/stream/parser → virtual `fetchOfficialJson` import → actual `fetchOfficialJson(url, init, transport)` → `createTpexHeaderFetch` → injected wire.
- Daily close: same actual provider path, primary synthetic 302 `/errors` → existing fixed daily-close fallback → same guarded injected transport. No error-page redirect followed.
- Latest institutions: actual `officialOnline('institutional','TPEx')` → same helper/transport → actual `parseTpex` and `assertDataset`.
- Monthly history: actual `tpexMonthlyLatest('6173','2026-10-22')` → actual monthly cache and URL builder → virtual `officialPublicRead` import → actual `createOfficialPublicReader(transport)` → transport → actual month identity/unit/row validation.
- Historical institutions: actual `institutionalSource('TPEx','2026-10-22')` → actual URL/init → same redirect helper injection → actual bounded body and JSON parse → actual `normalizeTpexDay`, date/24-column/total-count/accounting checks.

The experiment entry exports provider methods for isolated calls, not Source HTTP/Owner/HMAC endpoints. Production enablement remains intentionally absent. CSV fallback, MIS and other paths are outside the five-target experiment and are not claimed wired; there is no synthetic network success for them.

## Matrix (offline intercepted transport only)

| Actual requested path | Legacy | Browser-compatible | Payload evidence |
|---|---|---|---|
| /openapi/v1/tpex_mainboard_quotes | PASS | PASS | retained selected three-stock official payload, date 2026-10-22 |
| /openapi/v1/tpex_mainboard_daily_close_quotes | PASS | PASS | same retained payload, synthetic primary 302 to exercise actual fallback |
| /openapi/v1/tpex_3insti_daily_trading | PASS | PASS | explicitly synthetic one-row contract/accounting control |
| /www/zh-tw/afterTrading/tradingStock | PASS | PASS | explicitly synthetic one-day monthly schema/unit control |
| /www/zh-tw/insti/dailyTrade | PASS | PASS | explicitly synthetic 24-column institutional control |

Wire assertions cover exact host/path, date/code/type/response parameters, manual redirect and AbortSignal; actual month output preserves 100001 shares and 500010 TWD. Historical institutional synthetic net equals 20+10+5=35 shares. These figures are contract controls, not actual official market results. Existing caller Referer appears only in dailyTrade and is preserved; none is invented by the strategy. Original TWSE T86 request headers are unchanged even with browser-compatible transport.

Additional cases: monthly repeat uses its cache; separate strategies do not share caches; wrong stock identity is rejected; synthetic 403 and 429 preserve status and never activate price fallback; synthetic TimeoutError propagates. Existing tests cover body/redirect limits and retained quote parity. No relaxation of parsers or validation.

## Commands and results

- `node --test tests/tpex-provider-wiring.test.mjs`: 14/14 PASS.
- `node --test tests/tpex-provider-wiring.test.mjs tests/tpex-request-headers.test.mjs tests/market-reader-source.test.mjs`: 33/33 PASS.
- `bash scripts/sites-env.sh -- npx --no-install eslint tests/tpex-provider-experiment.mjs tests/tpex-provider-wiring.test.mjs`: PASS.
- `git diff --check`: PASS.
- Product TS/build inputs unchanged from 88d5333: reuse that exact product-code Production Build PASS and 127-diagnostic typecheck baseline; no claim of a new global typecheck PASS or repeated build. This commit only adds test MJS/report files outside tsconfig include patterns.

Initial harness test compilation failed because esbuild virtual imports lacked a file-namespace resolver. Fixed in the test harness; final results above are the completed rerun. No provider defect was inferred from that harness failure.

## 127 TypeScript diagnostics and release relevance

These existing diagnostics still fail a release gate that requires `tsc` exit 0. They are not all harmless or all confirmed runtime defects:

- 38 TS2307: missing `cloudflare:workers` declarations. Together with D1/ExecutionContext/Env missing types, these impair runtime/binding compile-time verification; missing ambient declarations alone do not prove a missing Worker runtime implementation. Never replace them with permissive `any` just for a green build.
- 28 TS7006 plus 19 TS2304 / 13 TS2552: implicit parameters / unresolved names (including D1 types). Require symbol-level review; some are declaration issues, others may be genuine unresolved runtime values.
- 8 TS2367: incompatible summary/history comparisons in `app/api/market-flow/route.ts`. Potential incorrect branch selection; route reachability and actual contract must be checked before deployment.
- 15 TS2339 / 3 TS2345: shape/argument mismatches in snapshot replication, trusted snapshots, quote date, ETF and industry paths. Potential missing fields/data-contract defects; not resolved by Headers.
- 2 TS18047 in `lib/institutional-anomaly-snapshot.ts:32` and 1 TS2532 in `components/stock/candle-chart.tsx:24`: potential null/undefined dereferences; need guards/path evidence before declaring safe.

Previous bounded vinext build succeeds, but that build is not equivalent to a passing typecheck. No formal deploy/resource proof is supplied here.

## Next Runtime evidence gate and rollback

Require separately approved safe Sites execution that does not mutate formal D1 or migrations; verified exact version, Owner policy and configured expiry; actual request/response metadata and complete data validation. Current diagnostic switch stays off. If execution requires a forbidden environment/deployment change, stop; do not substitute Codex/mock results. Observe real header transmission if the platform exposes it; otherwise mark it UNKNOWN. Use bounded identical-URL comparisons, not unrestricted retries. Existing original-D1 production safety block remains.

Revert this test-only commit to return to 88d5333. No product setting, secret, database or deploy rollback required. No deployment, merge, upstream HTTP call or production mutation occurred.
