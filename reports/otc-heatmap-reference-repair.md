# OTC heatmap official-change reference repair — 2026-10-25

Status: code candidate implemented; production validation/deployment BLOCKED. No application publication this round. Source v58 and Locked v32 retained. No D1 write, Secret, member, HMAC, quota, adjusted-K algorithm or mobile gesture change.

## Confirmed cause / formal evidence

Existing Source logs at 2026-10-25T12:12:24.401Z prove native Sites -> https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes HTTP200. At 12:12:24.695Z, `sites_official_online` price:TPEx records officialDate2026-10-22, records868, no-trade/suspended-unpriced24, excluded nonordinary125, PREVIOUS_CLOSE_UNVERIFIED868, networkMs233 and verifyMs116. Native sample closes: 3105=486,3131=1985,6173=293.5,6274=1420. No provider Change/reference fields were logged; they cannot be fabricated from this event.

The same successful invocation's previous-session /www/zh-tw/afterTrading/dailyQuotes lookup returned302 -> /errors. Other overlapping price/institutional invocations also returned302. Thus successful quote publication does not prove stable whole-market/history/institutional restoration.

Exact code chain: parseTpexDaily parses Change; normalizeOtcMarket previously deliberately set previousClose/previousTradeDate/change/changePercent null. Only the separate previous-session fetch could restore change. On its302 all868 stay unknown. canonicalMarketRecord calls priceIntegrity, which previously required a prior date and would strip any derived same-day reference again. validateLiveQuote also rejected that reference if prior date was absent. The canvas itself correctly maps null to unknown; changing its color protection would be wrong.

## Candidate implementation

- New official-change-reference.ts: strict finite decimal grammar (maximum6 decimals,32 characters), integer BigInt scale for exact close-change subtraction. Positive reference required. Proof binds exact TPEx symbol/date/close and recognized Change field/source. No NextDayReference/undated ReferencePrice substitution. Scientific notation, empty, '--', X, action labels and malformed signs remain unknown. No source-specific undocumented action-label interpretation is invented.
- otc-market-adapter.ts retains original same-row close/Change evidence and attaches referenceSource, referenceMethod=official-change, referenceTradeDate=current official publication date, providerChange, verificationStatus. previousTradeDate stays null: this is NOT an independently verified prior close. Invalid/missing change retains original gray behavior and optional dated fallback.
- data-integrity.ts and live-market.ts independently recompute that bound proof. No arbitrary verified flag bypass and no fabricated previous date. Normal prior-session validation remains unchanged. Only explicit OTC same-row evidence enables this path; raw/adjusted price math is untouched.
- official-online-market.ts reuses valid change proofs without another previous-day request; fallback only for unknown rows. It transports reference/evidence metadata through existing quote/HMAC data. New OTC edge-cache namespace prevents an old all-gray generation shadowing the new validation; protocol and Writer permissions stay unchanged. Existing sample log now includes bounded public reference fields and 1815/3264 when available, without credential headers.
- tpex-quote-history.ts marks independent dated fallback as previous-session-close / verified-previous-session, with its actual prior date/source. No new upstream route added.
- Coverage accounts for both reference methods. Existing turnover and heatmap sizing/filter/TopN/classification functions unchanged; no fake market denominator.
- Locked receives the same shared pure validation modules. It does not acquire a new HTTP provider or credential.

## Real saved samples versus formal response

The existing public official fixture `tests/fixtures/official/tpex/2026-10-22-selected-quotes.json` records actual selected OpenAPI fields, not a full native Sites response. Its closes match the formal log's three symbols. Candidate calculated results:

| Symbol | Date | Close | Saved official Change | Reference | Percent | Candidate tone |
|---|---|---:|---:|---:|---:|---|
| 6173 | 2026-10-22 | 293.50 | +9.00 | 284.50 | +3.16344464% | red up-3 |
| 6274 | 2026-10-22 | 1420.00 | -80.00 | 1500.00 | -5.33333333% | green down-5 |
| 3105 | 2026-10-22 | 486.00 | -26.00 | 512.00 | -5.078125% | green down-5 |
| 1815 | NOT_OBSERVED | null | null | null | null | NOT_VERIFIED |
| 3264 | NOT_OBSERVED | null | null | null | null | NOT_VERIFIED |

Do NOT label these as post-fix production API values or actual phone colors. Real flat/no-trade/special-reference samples with complete official payload remain unavailable. Separate synthetic tests cover flat0, decimal0.10, invalid sign/blank/special, unknown gray, zero-price/missing OHLC no-trade exclusion, and tampered symbol/date/price evidence. Next-day reference fields do not override valid same-day change and do not make invalid change valid.

Formal before-state quote count868 / verified change0 / unverified868 is supported by the event and deployed code.24 unpriced rows are combined no-trade-or-suspension, not individually classified as suspension. Active official market universe and post-fix full-market verified/unverified counts are UNKNOWN; neither catalogue890 nor868 is asserted to be the full active market. Input completeness remains partial.

## Validation and publication gate

Relevant tests: Source20/20 and Locked11/11 passed before final compatibility check; final rerun/build/type comparison recorded in task logs. Existing TypeScript errors are compared after normalizing moved line numbers. BigInt() constructors preserve the repository's older TypeScript target; tsconfig unchanged.

Formal GET https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/api/market-heatmap failed in this executor with `Tunnel connection failed: 403 Forbidden`, before reaching Sites. Not a Source403 or TPEx403. Supported tools cannot execute the authenticated native history/heatmap request; no browser tool is available. No owner manual test requested. Because five-stock original fields and revised production output cannot be verified, publication is STOPPED per user instruction. No deployment/package/Secret switch is attempted just to manufacture new diagnostic evidence.

Source and Locked existing versions remain v58 / v32, deployed commits8516411189beb3b64c2d2477074c62b7f1cc90be /2533646d0405679c83b349ed109b6289c01b2be8; sourceURL https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/ and lockedURL https://stock-lens-deployment-probe.jacky-peggy-6679.chatgpt.site/ . Candidate commits/PRs are NOT deployed versions.

Pending: native five-stock payloads including1815/3264; full latest market coverage, previous-session/special-action real cases; revised Source/Locked equality; cache refresh and actual canvas colors; iPhone acceptance. TPEx302, price history and institutional recovery remain independent issues. STOP after heatmap reference scope.
