# TPEx explicit transport strategy candidate (2026-10-30)

Status: SITES_RUNTIME_NOT_TESTED / BLOCKED_PRODUCTION_SAFETY.
Base: PR #70, 56a8e749c549db5137019907fa907495acea0294. Contains #69 unchanged.
No external HTTP request, production setting change, deployment or production DB operation.

## Change and scope

- `lib/tpex-request-headers.ts`: explicit transport factory, default disabled. Only five exact HTTPS TPEx paths are eligible; TWSE and unknown paths pass the original input/init unchanged.
- `lib/official-fetch.ts`: optional third transport dependency, default native fetch; existing host, redirect, error-page and HTML guards unchanged. Existing online market and institutional callers need no changes.
- `lib/official-public-read.ts`: factory for isolated bounded readers with their own cache/concurrency state; existing exported reader remains the default native transport. Existing monthly history caller unchanged.
- `tests/tpex-request-headers.test.mjs`: fifteen cases covering default off, legacy, browser-compatible, all five paths, TWSE, identity headers, redirect guard, isolated cache and retained quote parity.

No environment flag, route, URL parameter or frontend control enables the strategy. No provider call site enables it. `official-online-market.ts`, `tpex-quote-history.ts`, `institutional-source.ts`, `institutional-tpex-history.ts`, price/date validators, Locked, HMAC and membership are unchanged.

## Headers

Legacy/default preserves each caller's exact existing headers: online requests retain StockLensV2/2.0; monthly public reads retain Accept-only; institutional requests retain their existing headers. There is no global rewrite to make these legacy callers identical.

Explicit `{enabled:true, strategy:'browser-compatible'}` changes only:

- User-Agent: `Mozilla/5.0 (compatible; StockLensV2/2.0; server-side HTTP experiment)`
- Accept: `application/json, text/plain;q=0.9, */*;q=0.5`
- Accept-Language: `zh-TW,zh;q=0.9,en;q=0.8`

No fixed Chrome release. UA identifies the actual server-side experiment rather than claiming a real browser. The factory does not add Referer, Origin, Cookie, credentials or Sec-Fetch headers. It preserves an existing caller-supplied Referer; no new official Referer requirement is asserted. Network restrictions and upstream rejection remain binding.

## Isolated usage only

```ts
const transport = createTpexHeaderFetch(nativeFetch, {
  enabled: true, strategy: 'browser-compatible',
});
// Existing OpenAPI / institutional transport, with unchanged guards:
await fetchOfficialJson(fixedOfficialUrl, legacyRequestInit, transport);
// Existing monthly bounded reader, with a separate cache per experiment:
const read = createOfficialPublicReader(transport);
await read(fixedMonthlyUrl, 'json', 3500);
```

Do not wire this into production without separate approved Runtime verification. Strategies must use separate reader instances to avoid comparison cache contamination. No automatic retries or extra fallback hosts were added.

## Actual offline validation

1. `node --test tests/tpex-request-headers.test.mjs tests/tpex-header-experiment.test.mjs tests/official-online-market.test.mjs tests/twse-crossday-reference.test.mjs tests/tpex-round1-recovery.test.mjs tests/otc-change-reference.test.mjs tests/tpex-resume-integer.test.mjs`: 68 pass, 0 fail.
2. `STOCK_LENS_LOCKED_CHECKOUT=/workspace/work/locked-adjusted-chart-evidence node --test tests/market-source-locked-integration.test.mjs tests/market-reader-source.test.mjs`: 8 pass, 0 fail.
3. `npm run build`: PASS.
4. `bash scripts/sites-env.sh -- npx --no-install eslint lib/tpex-request-headers.ts tests/tpex-request-headers.test.mjs`: PASS.
5. `bash scripts/sites-env.sh -- npx --no-install tsc --noEmit --pretty false`: FAIL, 127 existing diagnostics. Compared to pre-change log: no new error locations; three existing missing D1Database errors switch TS2304 to TS2552 with IDBDatabase suggestion. No claim of globally passing typecheck.
6. `npm run lint`: FAIL, unchanged 1674 errors / 197 warnings. No claim of globally clean lint.
7. `git diff --check`: PASS.

Retained official evidence: selected three-stock 2026-10-22 payload only, identical rows/content hash under both transports; not full market or fresh HTTP. Header, failure, cache and TWSE passthrough cases use synthetic transports. All fetches in tests are intercepted. No Sites/browser/mobile data acquisition or 403/302 improvement is demonstrated.

## Rollback and future gate

Revert this candidate commit to return to 56a8e749. No migration, secret, configuration or DB rollback is needed. Production is unchanged.

Future Runtime verification requires separately approved safe execution and Owner access; exact endpoint/parameters must be held constant, transport variants explicitly labelled, attempts bounded, manual redirect/timeout/size guards preserved. Record actual transmitted-header evidence when supported, HTTP status, content type, location, response hash, source date and validated records. Passing this isolated suite does not authorize activation or prove TPEx availability.
