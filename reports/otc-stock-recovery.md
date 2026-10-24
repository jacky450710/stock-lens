# OTC stock quote recovery

## Observed production failure

Source v53 logs on 2026-10-24 record TPEx quote/OpenAPI alternatives and per-stock tradingStock returning HTTP 302 to /errors. 8299 product responses then fail with generic native/publication errors; this does not establish that the four requested tickers have each been live-tested. Catalog identity of 6173, 6274, 3105 and 3131 is OTC. No evidence establishes an HMAC failure as the cause of these upstream rejections.

## Changes

- Both TPEx price OpenAPI paths now use the bounded streamed JSON parser, rather than only the alternate daily-close path. Parse rejection records byte/count metadata, never response bodies.
- Stock quote resolution separates official market quotes, per-stock monthly quotes, native cache and retained heatmap. Native/retained cache errors cannot cancel an independent official quote or replace the real upstream HTTP/error code. Same-symbol reads coalesce for 30 seconds; failed reads cool down for 15 seconds.
- An optional official previous-session calendar failure leaves valid dated OHLCV visible with unknown change. No previous close is inferred.
- Exact decimal conversion fixes fractional thousand-share/NTD multiplication rejected by integer validation (e.g. 1.001 thousand shares is exactly 1001 shares).
- Invalid-market/history retained stock cache is rejected before it can route an OTC stock through TSE data. A same-date cache/official OHLCV conflict retains the verified quote and exposes the history conflict without fabricated analysis or charge permission.
- Full analysis may return an independently validated quote when history is unavailable. Secondary datasets remain separate; unavailable inputs never become zero-score or synthetic bars. Locked already verifies the strict quote-only contract and does not charge it.
- Safe Source error responses carry bounded dataset/HTTP failure codes. The signed Reader identity, membership, quota and successful response signature contract are unchanged.
- Public quote summaries can be cached without replacing fuller cached histories.
- The existing metadata-only Fugle probe now checks Snapshot and at most one 6173 quote/history request. It stops on authentication/rate-limit failures. Website display remains default disabled; no Secret/config change.

## Verification limits

25 Source regression checks (8 new OTC recovery, 11 existing official-online and 6 existing OTC/unit cases), 10 Locked Reader/member checks, both builds and zero added TypeScript diagnostics. Captured official OTC fixtures cover 6173/6274/3105 for 2026-10-22 and are explicitly not new production evidence; no fixture is presented as a successful 3131 live result.

Actual private-Sites requests remain unavailable from the executor's managed CONNECT proxy. Production acceptance must distinguish official refusal from this executor restriction. All four new production quote/history dates remain unverified until real requests/logs exist. Fugle OTC entitlement and website redistribution permission are also unconfirmed; do not enable display based on key existence.

No D1 write/migration, Secret, member data, Writer/Cron, audience or hosting binding changes. The original TWSE path and all official TPEx endpoints remain.

Official endpoint/publication reference: https://data.gov.tw/dataset/11371 (TPEx publisher; open-data resource and scope).
