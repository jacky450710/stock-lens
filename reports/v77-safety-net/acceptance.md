# v77 / v44 — bounded last-good market reads and visible OTC fallback

## Scope and correctness

The Owner authorized publication after offline checks. No D1, schema, migration, binding, credential, production environment, Writer, Automation, membership/authentication, HMAC or quota-write changes. Existing frozen persistence core unchanged. Source baseline deployed9722af90 (v76), Locked baselinebed5c5ef (v43); preceding GitHub docs-only commits retained.

- A private public-market-response cache stores only provider JSON that has passed its existing parser; memory12 entries, payload2MB, TTL72h. Keys contain fixed provider/dataset plus validated4-digit stock code. Edge Cache API may evict it; it is not D1/permanent storage. On fallback, the same symbol/market/date/OHLCV/institutional/fundamental validation runs again. Corrupt, expired or future-cache timestamps fail closed. No alternate stock code/suffix guessing.
- MIS/Yahoo single-stock and FinMind datasets can use this cache when network reading fails. Original data date and original cache time are retained; stale quotes/bars visibly labelled and do not consume an analysis credit. Absent caches cannot create market evidence. Source memory/edge cache contains no member analysis, cookies or credentials; Locked retains existing signed read path.
- Transient fetch/network errors or500/502/503/504 can retry once within the original single4500ms total budget. Original4.5s timeout is retained; a full timeout may leave no retry budget. Retry counts against existing local request cap. No retry on302/401/403/429, no follow redirects/proxies/header changes. Parser failures are not retried. Existing per-provider/data-set cooldowns remain.
- OTC chip UI always has six period rows. Complete verified periods show their genuine totals; incomplete periods show `≈` observed subtotals, or explicitly provisional0 when no observations exist. Every such row remains incomplete and shows actual covered-date count. **This is display-only: unknown0 is not Verified Zero, not a daily institutional record, not a calendar completion, not input to914/scoring, and never persisted.** Explicit provider buy0/sell0 groups remain actual verified-zero observations. No statement of flat/no-significant-trading is inferred from403/302/timeout/empty data.
- Without valid historical chart bars, OTC technical area renders an actual validated latest quote snapshot and, only when real OHLC exists, one snapshot OHLC glyph. Indicative bid/ask reference is a labelled horizontal marker. It is explicitly not a historical trend/canonical daily candle and does not fabricate MA/KD/MACD. When no trustworthy quote exists it shows update/retry status, not made-up prices.
- Original ordinary listing identity checks,930-ish dynamic catalogue capability, v76 whole-retained-universe scan, completed/live date distinction, ETFs and strict data/model gates remain unchanged. No new providers or payment/API keys.

## Evidence

| Check | Actual result |
|---|---|
| Source related regression command retained inreports/v76-v43/regression-command.sh |261/261 |
| Focused OTC/cache/date/provider/fundamentals replay |47/47 |
| Latest safety-net tests including cache revalidation/expiry,403/no-retry,transient retry,explicit-zero versus missing-date distinction and static UI markup |10/10, included above |
| Locked related security/Reader regressions |52/52 |
| Production build |Source and Locked PASS |
| TypeScript |Existing Source127/Locked137 unchanged; new0; full-project typecheck remains nonzero |
| Changed-file ESLint |No new errors or warnings; existing errors retained |
| Shared modules and diff |4 byte-identical modules; diffcheck PASS |

Commands: `bash /tmp/v67-final-command.sh`; `node --test tests/otc-safety-net.test.mjs tests/otc-graceful-etf.test.mjs tests/otc-direct-pipeline.test.mjs tests/otc-live-date-boundary.test.mjs tests/personal-otc-market.test.mjs tests/estimated-otc-heatmap.test.mjs tests/finmind-fundamentals.test.mjs`; Locked command retained atreports/v76-v43/locked-command.sh; `npm run build`; `npx --no-install tsc --noEmit --pretty false --incremental false`; ESLint JSON delta comparison; `git diff --check`.

All HTTP used by these tests is fixture/synthetic replay and isolated cache; static React markup is not a mobile browser screenshot. No current market coverage number, live60-session completion or iPhone/Safari acceptance is claimed. Managed egress still restricts Sites/MIS/Yahoo/FinMind. Native deployment receipt validates publication, not per-dataset Runtime availability. Owner-private audience and env revisions23/4 must remain unchanged. Actual native returned versions/deployment IDs are recorded separately after publication.

Rollback is deploying the previously saved Sourcev76 / Lockedv43. No D1 rollback, migration, cache-derived data backfill, Writer or Automation required.
