# Mobile candle interaction — 2026-10-25

Scope: chart interactions, geometry and compact controls only. No TPEx/provider, membership, HMAC, quota, Writer, D1 or Secret change.

- Browser touch action is pan-y: vertical page scroll stays native, horizontal motion is handled by the chart. Pointer capture starts on down. Intent locks after 4px with a 1.15 direction ratio, preventing a later diagonal movement from switching axes. Pointer cancel/lost capture clears the gesture. Overlays ignore pointer events; taps/crosshair and zoom/reset remain available.
- Mobile (<=600px) SVG geometry is 360 high instead of 260; price area is 258 instead of 158, volume baseline 325 instead of 225. Viewport width remains fluid. Chart price labels use measured widths and 12px on mobile. Grid opacity is reduced.
- Daily initial/reset viewport is at most 32 bars instead of the entire selected 3/6/12-month range. Explicit range changes remain honored, other timeframes retain their counts. Body width remains 65% of each slot; fewer bars increase body width/spacing. At 266px plot width, 32 bars give 8.31px slots and 5.40px bodies. This is geometry, not measured phone screenshot evidence.
- Toolbar uses compact 44px minimum touch targets, separate gap toggle row and compact OHLC/MA spacing. Daily gap formation/basis/fill, MA calculations and real volume are unchanged. SVG price and volume coordinates, clipping and gap bounds use the same geometry.

Validation: 11 relevant tests passed per checkout, including captured official TWSE 2330 10/15 2450–2490 gap SVG. Production builds run in both checkouts. TypeScript compared with prior baseline; existing errors are not claimed fixed. No new provider calls or data assumptions.

PENDING: actual iPhone/Safari drag, vertical scroll arbitration, pinch/tap, dark/light readability, mobile screenshots and production chart acceptance. Supported Sites cua_repl/browser unavailable; no emulated markup is presented as phone acceptance. Deployment success, if recorded by Sites, is publication evidence only. STOP after this scope.
