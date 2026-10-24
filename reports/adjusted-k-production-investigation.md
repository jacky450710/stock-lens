# Adjusted K production investigation — 2026-10-25

No application change, database write, Secret change or deployment this round. Source v58 / Locked v32 retained. Prior local regression success is not repeated as production acceptance.

## Actual production storage evidence

Supported Sites DB overview identified Source DB / adjusted_price_history. Read the entire table using 85 bounded pages (25 rows maximum; continuation from returned next_offset), stopping at next_offset=null. No truncated cells/pages. Total 2115 rows and 8 symbols. No membership/session tables were read.

| Symbol | Actual stored rows | From | Through | Revisions | Stored OHLC shape passes |
|---|---:|---|---|---:|---:|
| 2330 | 0 | null | null | 0 | 0 |
| 1303 | 265 | 2025-09-08 | 2026-10-13 | 1 | 265 |
| 6949 | 258 | 2025-09-09 | 2026-10-14 | 1 | 258 |

These are stored counts, NOT counts accepted by the running API/chart. Raw volume/OHLC pairing and complete corporate-action provenance remain unverified. Table has no 2330 rows anywhere, not merely absent from first page. Other stored symbols: 2059,2241,2303,3008,3653,3661. Full table may change after this observation; no writer was invoked here.

1303 revision: 8af024f143810449fda1f56e1e36b2c55b1e9ae5370184701378a616812ead4e; factors 0.9951951951951952 / 1.
6949 revision: 5b1f4806de46ef1961a40cbc5c7ad9b402b2be54458cf9e891d1d59c7d25abe0; factors 0.049447443181818186 / 0.05 / 1. Before 2026-08-27 suspension, 8/24–8/26 rows factor0.05; 9/7–9/9 factor1.

Official TWSE verification for the sample event: https://www.twse.com.tw/zh/announcement/change/twtb7u.html (also published https://www.twse.com.tw/exchangeReport/TWTB7U?date=undefined&response=html&selectType=undefined ). Official table identifies 6949 沛爾生醫-創, suspension 2026-08-27, resumption 2026-09-07, exchange ratio20, face value10 ->0.5. This confirms that particular event/date and factor transition, not every action in the stored revision. No new factor calculated or written.

## Trace by layer

| Layer | 2330 | 1303 | 6949 |
|---|---|---|---|
| Live D1 adjusted table | 0 rows; no revision | 265 / through10-13 / revision above | 258 / through10-14 / revision above |
| Raw D1 publication / Source response history | NOT_OBSERVED | NOT_OBSERVED | NOT_OBSERVED |
| Source detailSnapshot | Code deterministically passes empty storedAdjusted to adjustedWindow -> null, provided observed DB remains the same; no running API invocation evidence | Runtime validation unknown | Runtime validation unknown |
| Source API adjusted count/status | PENDING, not observed | PENDING, not observed | PENDING, not observed |
| Resolver / signed Reader / Locked | PENDING | PENDING | PENDING |
| stock-chart-state / Candle Chart final mode | PENDING | PENDING | PENDING |

No raw bar count is fabricated. For 1303/6949 it is not yet known whether mismatched dates, raw-price corrections, volume units, a reference/revision issue, timeout or front-end state caused the live failure. Stored shapes and factor1 anchor alone do not prove validity. Source helper also requires every stored adjusted date to overlap raw history; an older stored prefix outside a bounded raw read-through can reject the candidate. This is a code-path risk, not proven the active production cause without actual raw response. No speculative relaxation deployed.

## Actual API attempt and logs

One GET attempt to https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/api/stock?history=1&adjusted=1&id=2330 failed with executor URLError: Tunnel connection failed: 403 Forbidden. It failed at CONNECT before Sites; this is NOT a Source HTTP403, adjusted validation result or HMAC rejection. Supported tools expose Sites logs/storage/hosting but no arbitrary authenticated runtime HTTP execution; supported browser is unavailable. No credential was copied into a command/URL.

Recent Source errors (UTC 2026-10-24T17:23:27.826Z,17:23:34.702Z,17:29:50.328Z,17:29:59.591Z,17:30:37.843Z) show outcome canceled; available safe fields do not identify a stock/path/adjusted rejection. They cannot establish a 15-second timeout, CPU1102 or this request's failure. No such cause is asserted.

## Existing backfill and why not invoked

`persistedHistory(id, build=true)` -> `refreshAdjusted` -> `actionsFor` -> `persistPrices` is the legacy generation path. actionsFor calls FinMind dividend/capital-reduction events and Yahoo dividends/splits, requires verified event coverage; persistPrices writes adjusted_price_history and snapshots. The production Source worker routes history to read-only publishedMarketResource and does not invoke legacy build merely because adjusted=1 was requested. Thus a history GET is NOT an authorized regeneration job; no current Source read-only path fills a missing 2330 adjusted store.

The read-only flag/Writer protections were not lifted. Existing commercial/public-display rights and full event coverage for these providers have not been established in this round; no provider was called, no coefficients invented, no formal backfill attempted. Supported official event data can be investigated once genuine runtime access is available, but a single verified 6949 split does not authorize treating all other events absent.

## Outcome and deployment

Confirmed storage gap: 2330 missing entirely, other requested histories stale. No before/after API payload comparison or true raw-adjusted switch success obtained. No new Build/tests/deployment to imply recovery. Necessary next condition: supported authenticated access to the actual Sites history/diagnostics API (or native runtime HTTP execution) that bypasses neither app auth nor network controls, enabling correlation of raw/adjusted counts and exact rejection. Then repair only the proven layer; if generation is required, first validate complete action coverage and provider use rights, retain backup/recovery and current write limits.

Source v58, commit8516411189beb3b64c2d2477074c62b7f1cc90be, deployment appgdep_6adce94fda988191b7d056d51acac8cc, https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/ .
Locked v32, commit2533646d0405679c83b349ed109b6289c01b2be8, deployment appgdep_6adce9771f9c8191a5f647ea0152c505, https://stock-lens-deployment-probe.jacky-peggy-6679.chatgpt.site/ .

Report commits update PR58/59 only, not deployed application versions. Production API / mobile Safari acceptance PENDING. No claim that adjusted K has recovered. STOP.
