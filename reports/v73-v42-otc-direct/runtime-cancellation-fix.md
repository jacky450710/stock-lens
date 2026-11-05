# Native Runtime cancellation follow-up (Sourcev74)

Sourcev73 native publication succeeded, but retained Worker events showed `/api/market-heatmap` invocations canceled after6008ms and4572ms (request214af6aedfe38b76e50251c632873e3a and0173fa7e2dffb5a748b562e257bd6d8d). These are canceled invocation outcomes, not evidence of TPEx HTTP status or successful stock analysis.

The owner-private heatmap still awaited `officialOnline(price,TPEx)` alongside MIS. It now uses MIS directly in that authorized mode; the original official adapter remains available outside that branch. This removes known-blocked TPEx wait without adding any FinMind heatmap requests.

Also preserved explicit per-provider failure codes when both Yahoo and FinMind history fail, instead of replacing them with a generic error. Optional dataset failures retain valid candles and clear error reasons. Quote-only summaries keep an institutional query anchor, not fabricated institutional rows.

Verification: Source259/259 regressions,25/25 main-path/provider tests (including dual403denial), Production Build PASS;127 existing TypeScript diagnostics,0new;0new changed-file lint diagnostics; diff check PASS. No SQL/binding/settings/Secret/Writer/member/HMAC changes. Locked remains the already published v42.

This follow-up makes the final Source release v74 because saved Sites versions are immutable; it does not claim formal individual-stock success. Originalv73 code/tests and evidence remain in the previous commit.
