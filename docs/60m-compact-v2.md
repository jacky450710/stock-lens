# Hourly chart compact V2 — unlocked

Deployed baseline v22: `93fb4e7099830617bc79c8059ff822b35ac6bc9f`. Separate branch `fix/premium-unlocked-60m-compact-v2`. No deployment.

## Minimal presentation changes
- Port the reviewed V1 chart-only label/format fixes onto this release's own deployed baseline, then compact the hourly presentation. No merge of the other release or unrelated pending UI work.
- Technical panel: replace duplicate long status/history paragraphs with one native details summary (actual last bar timestamp/count). Keep source, full Taipei date range, fetch time, insufficient MA60 history and detailed failure reason in collapsed details. Keep visible stale/error/provisional warnings. Reuse the original refresh callback; no new fetch.
- Hide hourly-only disabled raw/adjusted controls, preserve their original daily/weekly/monthly behavior and state logic. Compact MA legend to two colored columns. Default hourly tooltip omits duplicated latest timestamp only in technical view; selecting older bars restores it, and partial/provisional flags are never hidden.
- Shared CandleChart: mobile price axis 12px, measured SVG glyph reserve plus 4px inner/outer padding. No comma grouping in hourly prices; shared tick/decimal precision unchanged. Preserve volume formatting. Remove redundant hourly SVG padding; compact tooltip/toolbar margins while zoom controls stay >=44×44px.
- Mobile CDP uses short marks at real Y coordinates plus a five-price list; desktop has label avoidance/leaders. CDP values, MA formulas, source adapters, fallback, resonance classification, member/auth, cache, DB/schema, Secrets and schedules unchanged.

## Fresh verification
- Production build for this checkout: PASS, with existing build warnings.
- Focused regression: 62/62 PASS (includes own deployed chart comparison for day/week/month raw/adjusted, MA/price/CDP engine tests, compact missing/stale/error/partial states, CDP V1 summary rules).
- Typecheck: existing 146 baseline diagnostics, zero added signatures. Not a clean whole-project typecheck.
- Chromium: 24 comparisons = 390/430/1440 × Light/Dark × synthetic high/ordinary prices × actual StockHome technical / actual ResonanceChart decision. Wait for full stock payload and real hourly state before measuring. Axis text fully inside SVG, no page overflow, CDP list/labels nonoverlapping, zoom/pan/tap/crosshair/volume/four MA paths intact, details reveals source/range without another API call. Zero external requests or script exceptions.
- Actual plot width = clip-path SVG width × screen transform. Right axis reserve includes actual SVG screen space to the plot's right edge. First candle top is measured relative to its panel top; info height is panel top→SVG top. Measurements cover synthetic high-price OHLCV, not official 8996 quotes.

|Viewport|Page|Axis px before→after|Plot px before→after|First candle top before→after|Saved info height px|
|---|---|---|---|---|---|
|390|technical|69.02→52|250.22→272|667.8→385.82|283.38|
|390|decision|68.87→52|228.38→250|402.58→380.36|25|
|430|technical|69.23→52|289.98→312|615.95→362.82|254.38|
|430|decision|69.12→52|268.1→290|402.9→380.36|25|
|1440|technical|70.37→59|946.69→963|508.56→413.82|95.19|
|1440|decision|70.37→59|924.68→941|387.5→388.36|0|

All 24 rows, including normal-price symbol 2330 and both themes, are in measurements.json. Both releases have matching measurements.

## Evidence / limits
The two real phone images mentioned by the user were not attached in this task. These actual browser screenshots use explicitly synthetic fixtures, with an offline QA watermark. No API Key, live market request, production member or D1 is used. Do not interpret this as official 8996 market verification or a deployment acceptance.

## Local preview
Download `tools/compact-v2-unlocked-preview.zip`, unzip. For technical view open `compact-technical-after.html`, choose 8996 then 技術→60分; the locked preview uses a clearly synthetic trial identity. Open `compact-decision-after.html` for the decision chart. Before versions are included, as are all 24 screenshots and the measured results. No project installation or server needed; CSP blocks network and technical fetches resolve only local fixtures.

Rebuild previews after `npm run build`: `node scripts/build-compact-preview.mjs /absolute/path/to/own-deployed-baseline-checkout`; run `node tests/compact-browser.mjs`. Focused unit scripts are recorded in the source tests. No production deployment is performed or authorized by this branch.

## Deployment readiness
Ready for separately authorized controlled deployment based on successful local build/UI/focused tests, with known baseline typecheck limitations recorded above. Re-confirm current production commits first and stop on drift. This branch does not itself activate/deploy anything, change a Site setting, restart schedules or modify any persistent data. Formal phone/live-data acceptance remains pending.
