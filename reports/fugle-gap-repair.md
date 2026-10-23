# Fugle OTC, minute chart and daily gap delivery

## Production findings before repair

Source v52 application logs for 2026-10-23 show timeframe=15 reaching Fugle and receiving HTTP 200, then `FUGLE_SESSION_ALIGNMENT_INVALID` (2059). They do not contain the rejected timestamp, so the exact row cannot be retroactively proved. New errors log only timestamp/local minute/interval, never response bodies or credentials.

The TPEx `tpex_mainboard_daily_close_quotes` alternative returned HTTP 200 then `OFFICIAL_ONLINE_BYTE_LIMIT`. The primary and institutional endpoints still redirected to `/errors`. A successful HTTP status is not evidence of validated prices.

## Repairs

- Keep provider 13:30 closing-auction observations at their original timestamp, with an explicit auction marker and zero added trading duration; reject all later or misaligned observations. No daily-to-minute conversion.
- Valid 15-minute observations can render before 60 bars accumulate; MA60 remains unavailable until sufficient history. Existing 60-minute minimum and indicator mathematics retained.
- Request key/state remain separated by symbol, timeframe and member scope. Minute reads no longer wait for a full daily analysis payload. Visible failures include a safe ASCII error code.
- Daily gaps get an independent official price-session calendar and reconciled monthly disclosed changes. Monthly OHLC/volume must match existing history before adding reference metadata. Unknown or mismatched actions/references never paint a gap. History is not overwritten or persisted.
- Daily gap toggle, existing SVG plot clipping/axis/pan/zoom, memoized model and original/adjusted price separation retained.
- A captured real TWSE 2330 example has an unfilled 2026-10-15 gap at 2450–2490 as of 2026-10-22. This is fixture/algorithm evidence, not phone acceptance.
- TPEx alternate JSON is parsed incrementally, retaining ordinary stock rows only, with source/retained/excluded counts, per-row/total byte and record ceilings. Malformed/truncated responses fail closed.
- Fugle OTC whole-market fallback is server-only and default disabled, requiring independent website-display permission and a volume contract. No new configuration or Secret was set. Snapshot has no independently dated previous close: change is not reverse-engineered from an unverified difference.
- Owner-private capability URL: `/api/quote?id=6173&capability=fugle-otc`. Exactly one Snapshot test; only a 403 permits one 6173 quote test. Safe metadata only, ten-minute single-flight/cooldown; no market sweep, no quote redistribution, no D1 write.

## Checks

20 focused tests passed; 8 existing 60-minute contract/request tests passed; 10 Locked Reader/member boundary tests passed. Both production builds passed. TypeScript adds zero diagnostics against the respective existing baselines. Existing project-wide diagnostics remain. Safety regression: 9/11 passed; the two failures also occur on the untouched v52 baseline (legacy expectations that /api/data-refresh GET returns 503 instead of 405, and an obsolete synthetic full-analysis request succeeds without the current completeness contract). No safety gate was weakened to make those tests pass.

The seven shared UI/normalizer/model files are byte-identical between Source and Locked. Source-only HTTP adapters are not installed as an alternative Locked market authority. HMAC, member/credit code, configuration, Sites audience, original D1 binding, Secrets, paused automation and inert scheduled handler were not changed. Deployment migrations, queues, R2 and KV remain empty; Locked has no D1 binding.

## Required actual acceptance

Fugle Snapshot entitlement, website display rights, live 2330/1303/6173 minute payloads and phone chart visibility are not proved by local tests. Executor private-Sites access remains blocked by its CONNECT proxy; production application logs and an owner-browser request are needed. Do not label those incomplete checks successful. Do not enable Fugle OTC display or any Writer/Cron based on this report.

Official references:
- https://developer.fugle.tw/docs/data/http-api/snapshot/quotes/
- https://developer.fugle.tw/docs/data/http-api/historical/candles/
- https://developer.fugle.tw/docs/pricing/
