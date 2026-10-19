# Premium V2.7 visual-only changes

The shared Canvas renderer measures the actual system font and selects a horizontal company label, an upright Chinese column (Latin/number runs stay horizontal), a code, or no text when neither fits at readable size. Text is clipped to its tile. Measurement results are bounded and cached per context/font/text; fitted labels are weakly cached by layout and context. Weighting, grouping, market dates, classification and values are unchanged. The tap detail now also includes the fine industry.

The reported design-instruction sentence was not present in the production source. A presentation-only label guard suppresses this specific class of instruction if it arrives in a cached company-name field, including in the detail/list. Raw trusted records remain untouched.

`market-movement.ts` supplies only display direction: validated change or valid close/previous close, never open, institutional flows or candle color. Zero/missing/contradictory direction is neutral. Contradictions return reason codes and the Hero records a client diagnostic. Price, change and arrow share `price-up`, `price-down`, `price-flat`; distinct day/night tokens do not reuse analysis/brand mint. OHLC, volume, CDP and other ordinary figures keep their current styling. Search and watch currently have no latest-price fields, so no new fetch or quote display was added there.

## Focused verification

- `node --test --test-reporter=spec tests/premium-v27.test.mjs tests/premium-v26.test.mjs`
- Locked additionally runs `tests/premium-v26-locked.test.mjs` against its existing server permission boundary.
- `node tests/premium-v27-mobile.cjs` uses local Chromium, production React/CSS and explicit UI fixtures. It requires `official-samples.json` in `PREMIUM_QA_OUTPUT` (default `/workspace/work/premium-v27`). The evidence must come from the official dated source below; no production credentials or datasets are packaged with the UI tests.

Official read-only control source: https://www.twse.com.tw/exchangeReport/MI_INDEX?response=json&date=20261014&type=ALLBUT0999

2026-10-14 controls: 2327 close 627 / change +28; 1108 close 11.15 / change -0.05; 2330 close 2490 / change 0. No production D1 write, provider update job or scheduler action was performed. Heatmap turnover weights in browser tests are explicitly synthetic layout fixtures, not official turnover.

Chromium 390/430 × Midnight/Daylight: no page overflow/errors; actual font measurements fit all eight shape/name cases; tap exposes name/code/turnover/change/industry/date; up/down/flat/missing/conflicting quote colors are synchronized; theme toggle works. One initial heatmap request, none from visual controls.

Local first-screen timing (8 cold samples per version, not production network latency): P50 415.6→437.1 ms, P95 434.4→473.5 ms. Top100 first draw 16.1→17.5 ms; cached P95 3.7→1.6 ms. Dense all-stock fixture cached P95 2.4→2.1 ms; its first draw increased 26.1→152 ms while displaying about 2.7× as many text runs. Selection/theme redraw reuses fitted labels; no per-scroll measurement is introduced. These figures do not claim official-site network performance.
