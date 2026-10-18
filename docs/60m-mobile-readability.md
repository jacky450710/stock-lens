# 60m chart mobile readability (unlocked)

Base: `93fb4e7099830617bc79c8059ff822b35ac6bc9f` (Premium Source v22). This is a separate branch from this release's actual deployed baseline, not a copy of the other release.

## Scope
- Existing CDP line price/Y anchors retained. Mobile chart uses five short colored marks plus an explicit AH/NH/CDP/NL/AL price list. Desktop labels have bounded vertical avoidance and leaders; only label positions move.
- 60m axis uses actual SVG glyph `getBBox()` measurements plus 5px inner/outer spacing, replacing the fixed 66px reserve. Remove redundant SVG padding for 60m only. Visible MA values participate in chart bounds so outlying lines remain visible.
- Scoped `formatIntradayPrice` delegates to the existing shared price precision/tick formatter, then removes grouping. Applies only to hourly chart/tooltip/current/MA/support/resistance/CDP/evidence prices. Volume, turnover, percentages and other timeframes retain existing formatters.
- No provider, CDP/MA/resonance formula, cache, member/auth, theme, D1/Secrets/schema/Cron or production changes. No deployment.

## Fresh local verification
- Production build: PASS (existing chunk-size/static-route classification warnings remain).
- Focused tests: 60/60 PASS. Includes formatter/label placement, SSR comparison against the exact deployed CandleChart for day/week/month × raw/adjusted, outlying MA containment, existing 60m/chart/CDP/MA engine tests, and existing CDP V1 card tests.
- Typecheck: 146 existing baseline errors; zero added diagnostic signatures. Not represented as a clean full-project typecheck.
- Chromium: 390/430/1440 × Light/Dark × dense/coincident/top-edge/bottom-edge. Five labels never overlap; original dense-case CDP line Y values identical before/after; numeric CDP levels always match model. Axis text inside SVG; no page overflow. Real pointer pan, button zoom, pinch, keyboard crosshair, MA toggles and pivot markers verified. Zero JS exceptions or external requests.
- Actual plotted horizontal length is clip-path width in SVG units × the rendered SVG screen transform, not the device width or the non-rendered clipPath bounding box.

| Viewport | Before plot px | After plot px | Gain px |
|---|---:|---:|---:|
| 390 | 228.38 | 241 | +12.62 |
| 430 | 268.1 | 281 | +12.9 |
| 1440 | 924.68 | 939 | +14.32 |

Measurements are identical across both releases in this standard chart container. Dark and Light match.

## Evidence limitations
No original phone screenshot was attached to this task. The 8996 name and 4250–4342.5-scale prices are explicitly SYNTHETIC layout stress fixtures, not official 8996 quotes and not reconstructed user market data. Preview uses the real chart component and existing calculation engine. This verifies layout and interaction, not live Fugle availability or production restoration. No production API was called.

## Reproduce
1. `npm run build`
2. `node scripts/build-chart-mobile-preview.mjs /absolute/path/to/own-baseline-checkout`
3. `node tests/chart-mobile-browser.mjs` (system Chromium; completely offline)
4. `node --test tests/intraday-chart-presentation.test.mjs tests/chart-presentation-regression.test.mjs` plus this release's existing relevant tests.

For manual review: download `tools/60m-mobile-unlocked-preview.zip`; unzip and open `60m-mobile-before.html` / `60m-mobile-after.html` in Edge/Chrome. No installation or server. Screenshots and measurements included; CSP blocks all network requests.
