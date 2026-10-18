# CDP × 60分K 共振區 V1 — development only

Branch: `feature/premium-cdp-60m-resonance-v1`, based on Premium Source
`2cef71eec601eae36d25833f08587ddf011d5491`.

The owner confirmed Locked v19's 2330 candles, volume and MA60 are normal before
this phase began. Source v21 and Locked v19 are not deployed or modified by this
feature branch. No new credentials, network calls, polling, API, database access,
membership behavior or schedules are introduced.

## Rules (deterministic observation, not prediction)

Existing `resolveCdpReference`, `assertIntradayPublication` and `hourlyIndicators`
supply the unchanged CDP and MA60 calculations. Only completed, validated bars are
used. At least 60 completed bars, a valid current price and matching stock/date
are required. Missing/stale/failed or date-mismatched inputs mean no current
resonance, while valid historical metrics may still be displayed with their dates.

Rules run in this order:

1. **強多共振**: price > CDP, price >= NH minus the configured proximity, 60m close
   > MA60, and short-term 60m trend up. This is not a multi-close "站穩" guarantee.
2. **偏多觀察**: price > CDP and 60m close > MA60, without a downtrend; or price is
   near CDP while the 60m close is above MA60 and trend is up.
3. **無明確共振** takes priority over bearish classification when price/CDP and
   hourly/MA60 disagree, or when their direction contradicts the short-term trend.
4. **偏空觀察**: price < CDP or 60m close < MA60, after excluding those conflicting
   and bullish-watch cases. Equality/remaining neutral cases have no clear resonance.

Configuration is centralized in `CDP_HOUR_V1`. NH/CDP proximity is the greater of
0.3% of that reference and one existing exchange tick. Trend uses the last three
completed hourly closes: monotonic movement with a first-to-last change greater
than max(one tick, 0.1% of the last close) is up/down; otherwise sideways. These are
conservative V1 observation parameters, not optimized or backtested thresholds.

## UI and isolation

The card appears in the existing Decision tab's F1 area. Conclusion comes first,
then hourly close, MA60, position and trend. A native, default-collapsed details
element contains AH/NH/CDP/NL/AL, conditions, sources and dates. It remains visible
when the existing F1 view cannot resolve CDP or minutes, with an explicit reason.
Existing zone detection, ATR/pivots, race track, charts and data-loading behavior
are retained. Midnight/Daylight tokens are reused.

Production changes are confined to:

- `lib/cdp-hour-summary.ts`: pure summary rules/configuration.
- `components/stock/cdp-hour-summary.tsx`: read-only card/presenter.
- `preview/midnight-f1.tsx`: integrate the card with existing resolved inputs.
- `preview/resonance.css`: scoped card layout.

## Preview without a server or API key

Download `tools/cdp-hour-v1-preview.zip`, unzip, and open
`cdp-hour-v1-preview.html` in Edge/Safari. Everything is bundled; external network
access is blocked by CSP. All data is visibly marked **synthetic local test data**;
this is a UI preview, not a production quote or resonance acceptance record.

Scenario buttons cover the four conclusions, unavailable data, mismatched dates
and stale cache. Details and the theme toggle are interactive. Rebuild locally:

```
node scripts/build-cdp-hour-preview.mjs
```

## Checks rerun

- 19 new rule/card tests, including contradictory signals, missing/invalid/short
  history, stale cache, dates, identity, immutability and default-collapsed details.
- 4 existing real chart/period regression tests.
- 32 existing provider/fallback/cache/member/upstream route tests.
- Local Chromium: 390/430 × Midnight/Daylight, seven scenarios, readable numbers,
  no page overflow, accordion operation, zero external requests and JS exceptions.
  It renders the bundled HTML in memory due managed file:// restrictions; this is
  not a claim of live production browser verification.
- Local production build passes. Full typecheck retains 146 pre-existing errors,
  with zero added/removed diagnostics; it is not reported as a clean typecheck.

## Future rollout

No deployment is authorized for this feature. Review the offline preview and
rules first. Source/Locked have divergent baselines; prepare a separate minimal
Locked port and build it against Locked v19 before any future dual-site rollout.
Do not overwrite Locked with the entire Source branch. Runtime data/date alignment
must be checked separately; displaying real minutes does not guarantee current
CDP data has the same effective date. Roll back a future UI release by restoring
the prior saved code version; no D1 changes are needed or included.
