# OTC reference repair on deployed baselines — 2026-10-26 Asia/Taipei

Status: PARTIAL code candidate / BLOCKED production acceptance. No deployment.

## Baselines and scope
Source v61 b48b9386bd27cf593d4e4fee3a0a495f71083cdd / Revision23; Locked v32 2533646d0405679c83b349ed109b6289c01b2be8. Ported only the existing OTC reference candidate (Source92340f6 / Locked09e670a) onto those exact bases. No diagnostic activation, upstream HTTP test, D1 write, provider addition, Secret/member/HMAC/quota/chart change.

## Confirmed defect
`market-daily.parseTpexDaily` parses official Change. Deployed `otc-market-adapter.normalizeOtcMarket` then clears change/percent/reference, retaining only providerChange. The previous-session TPEx request is the only restoration path. When it fails, these valid quote rows have null changePercent. `data-integrity.priceIntegrity` also requires a dated prior close and clears undated references on canonicalization; `live-market.validateLiveQuote` rejects them. Canvas mapping null to gray is correct and stays intact.

The existing candidate fixes that exact chain: bound same-row official-change evidence; exact decimal subtraction via integer scale; separate referenceMethod/source/date; no invented previousTradeDate; shared canonical/live validation; evidence transported with quote and full heatmap JSON; new OTC edge-cache namespace avoids reuse of the old all-gray generation. Only unknown rows use the existing dated fallback. Next-day ReferencePrice is never used. Malformed/special Change, invalid reference and unpriced no-trade stay unknown/excluded. Ordinary close is not mislabeled independently verified prior-session close. Turnover/filter/layout/color thresholds are unchanged.

## Production evidence and limits
Saved native Sites log 2026-10-25T12:12:24Z previously recorded price:TPEx 2026-10-22,868 verified OHLCV quotes,24 unpriced/no-trade-or-suspension,125 excluded nonordinary,PREVIOUS_CLOSE_UNVERIFIED868. This establishes a historical before state, not today's population.

This round read existing Worker logs only. 84 events returned (<100 cap), with price:TPEx OFFICIAL_REDIRECT_ERROR_PAGE/302 at 2026-10-25T23:23:50.515Z,23:23:50.660Z,23:23:57.657Z (Taipei10/26 07:23). No new request was sent to TPEx. These failure events have no successful population/Change payload; current success/failure counts remain UNKNOWN, not zero. Logs do not guarantee complete retention. Sanitized events are in otc-v61-reference-evidence.json.

Read-only D1 overview confirmed binding DB and existing snapshot tables. One bounded metadata page of data_snapshots contains older chunked snapshots, not the current online edge/isolate publication. It cannot establish current per-stock reference fields or full-market coverage. No member tables read; no changes to D1.

## Saved official samples (not post-fix Sites acceptance)
Fixture: tests/fixtures/official/tpex/2026-10-22-selected-quotes.json, selected fields copied from official OpenAPI; it is not a full native Sites response. The three close prices match the earlier saved Sites log. Exact candidate results:

| ID | Close | Official Change | Derived current reference | Percent | Tone |
|---|---:|---:|---:|---:|---|
|6274|1420|-80|1500|-5.33333333%|green down-5|
|6173|293.5|+9|284.5|+3.16344464%|red up-3|
|3105|486|-26|512|-5.078125%|green down-5|

Same saved fixture before/after candidate: verified change0/3 ->3/3. Full production after count UNKNOWN. No real flat, special-action or no-trade complete payload newly obtained. Separate synthetic tests cover flat0, decimal0.10, malformed/missing/special Change, no-trade exclusions, tampered identity/date/price, JSON transport and Top50/100/200/all. These are not full-market or iPhone evidence.

## Validation
Source and Locked each pass12/12 focused reference/normalizer/heatmap tests. Both Production Builds pass. Source broader relevant boundary run38/43: five failures reproduced unchanged on pristine v61 (four D1 test expectations blocked by existing Source write protection; one adjusted-history expectation BUILDING vs DATA_UNAVAILABLE). Locked boundary31/31. No claim of an all-green repository suite. git diff --check passed.

## Publication gate / next executable action
No publish: missing current full native market payload with official Change and post-fix Source/Locked/mobile acceptance. Existing failed TPEx paths were not retried; diagnostics remain closed. Current Sourcev61 Revision23 and Lockedv32 stay in place.

The next minimal permitted action is inspect an already saved complete official response or already-existing verified cache export (stock ID/market/date/close/Change/volume/turnover), replay it through this candidate, then verify actual authorized Source/Locked output and phone colors before publishing. No diagnostics, alternate provider or failing upstream retries are authorized by this report. If no such response/cache is available, obtaining new native evidence is a separate unresolved access constraint; do not manufacture counts or publish to generate evidence.

URLs: https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/ and https://stock-lens-deployment-probe.jacky-peggy-6679.chatgpt.site/ . No release/version increment this round. STOP.
