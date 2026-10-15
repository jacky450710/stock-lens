# Premium V2.9 data acceptance

Only Premium Source `appgprj_6ac7d3e5dd448191a733e606cae4b7b2` and Premium Locked `appgprj_6ac832f53dc48191aba115ae4ad6a064` are targets. No migrations or scheduler changes.

## What this release does

- Read published price references already in D1 before classifying heatmap availability; no provider calls in heatmap GET. Refresh revalidates published snapshots only.
- Hydrate company/valuation stores and official profile cache, merge persisted revenue history, keep a rejected new candidate separate from the prior trusted record.
- Request dated official PE disclosures; preserve unavailable EPS unless source/financial period/date are explicit.
- Decode MOPS Big5 archives, normalize ROC/ISO month formats, retain exact MoM/YoY month bases. Historical recovery requests at most four months with concurrency two per invocation.
- Share bounded public fundamental facts through a signed server-only Premium Source GET, after Locked's existing member guard. No member/session tables are exported. Locked hourly reads use the same Premium Source, rather than a second Yahoo fetch.
- Honor Yahoo rate limiting with persisted cooldown; force-read cannot override it. Missing minutes never become daily-derived synthetic candles.
- `/api/diagnostics?symbol=1303` adds `dataFlow`, using the same normalized resolved model as UI. Other controls: 2327,2330,2454,3017,3324,6805,2313. Available cached facts, absence, validation failures and provider errors remain distinct. `latestAvailableDate: null` means not observed, not not published.

## Jacky's production acceptance

1. Sign in to Premium Locked as the existing administrator. In Jacky Admin open the existing data-update diagnostics. Verify the Source Site ID and actual Writer release (`premium-writer-v25b-1`). No schedule is enabled by this release.
2. Read diagnostics for the control symbols using the signed-in browser. Compare latest persisted dates/values with the UI and Source. A metadata-only publication date does not by itself prove row completeness.
3. Use the existing **安全驗收 5 筆** only when the existing server readiness reports a verified current backup and rollback policy. If disabled, retain read-only mode; do not bypass it. A successful isolated smoke does not itself prove publish/Locked replication.
4. Keep the existing daily automation paused until production smoke, real D1 readback, trusted publish and incremental Locked replication all pass. No bulk historical replay is authorized by refresh.
5. Recheck minute data after the provider's retry time. If still rate limited, retain missing/stale status; an authorized minute-data provider is needed before real hourly/resonance acceptance can pass.

## Evidence boundaries

`tests/premium-v29.mjs` uses isolated local D1 and explicit fixtures. A separate read-only native Sites D1 export verifies the recorded production revenue, not a production backfill. `tests/premium-v29-worker.mjs` tests the compiled Worker/auth/read-only sharing/rate limiting against isolated D1. Mobile screenshots are local acceptance, not evidence that production providers have recovered.
