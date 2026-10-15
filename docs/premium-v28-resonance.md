# Premium V2.8 — F1 闖 CDP｜60 分智慧共振

## Scope and provenance

Premium branches only. No provider, CDP formula, membership permission, schema, Writer or scheduler change. The existing `/api/intraday` endpoint remains the sole hourly source: Yahoo Finance fine (5-minute) observations, aggregated and gated by the existing intraday publication validator. It can return a real missing/partial state; daily candles are never substituted. The source is a delayed secondary feed, not an exchange tick stream. Production source availability and retained history could not be inspected from Codex's restricted network and are not claimed as verified by the local tests.

`resolveCdpReference` uses the shared resolved trusted price data and chooses the last available completed daily row strictly before the effective quote date. It records source/applicable dates, validated OHLCV and formula version. No holiday is inferred solely from weekday. Existing `cdpLevels` and `quoteTick` are reused unchanged. Five-level values are not changed to a nearby MA.

## Deterministic engine

`lib/cdp-resonance.ts` centralizes four hourly SMAs, strict 2-left/2-right pivots, a 14-observation mean true range and the configurable tolerance. Initial parameters are k=0.2, minimum one tick, maximum 0.8% of the CDP reference price, maximum cluster span two tolerances. These are conservative V1 defaults, not backtested optimal parameters. Executable tick rounding bounds price bands. ATR absence does not create arbitrary tolerance.

Each MA family counts as one source, all pivot structure as one source, CDP as one source. MA60 has priority if actually present; otherwise the longest participating MA is explicitly named. CDP alone and MA-only clusters do not create CDP resonance. Overlap merges must pass the same bounded-span rule; an overlapping candidate that cannot merge is rejected rather than left as an inconsistent second band.

Only complete, finished hourly bars are used. Pivots carry pivotTime and confirmedAt; evaluation filters by as-of time. Day-specific zones are formed by chronological replay within their applicable day using only then-known MA/pivot evidence. A changed evidence family/anchor rebuilds a zone instead of retroactively adding a later pivot to the initial formation. Formation prices remain a versioned record; later matching evidence cannot rewrite a past price confirmation. Events record the bounds/close/time used. Breakout/breakdown is pending after one completed close; a later retest and at least two consecutive outside closes plus non-conflicting slope are required for role conversion. Volume confirmation is separate and never adds an independent price source.

New effective dates use new zone IDs. Other-day hourly data is labeled and excluded. Derived event history is replayable from the trusted series, not written into a new production D1 table. Three-stage observation requires MA60 and enough confirmed pivots; missing inputs do not force a stage or give trading advice.

## UI and request path

The Premium F1 car, five true-price positions and original tabs remain. Current summary shows support/resistance/testing, true bounds, MA anchor, strength and lifecycle independently. Detailed K chart mounts only after a click through a lazy component. It shares the existing member-scoped stock query cache and 30-second request deduplication with technical-tab intraday loading; only the active decision tab polls. There is no analysis POST or additional quota deduction on expansion.

The existing CandleChart accepts optional overlays/MA visibility/current-price inputs; without them, the old chart behavior remains. Price and time coordinates control candles, CDP lines, band start/width, pivots, events and current price. Historical views hide pivots not yet confirmed, bands not yet formed and a later current-price marker. The detail uses the original time-viewport zoom/pan/pinch implementation, not CSS scaling. Separate pivot label slots avoid crowded high/low text. Detailed reasons and event records fold independently.

## Verification (local, not production-data claims)

- 24 engine checks in each Premium checkout: formulas/date fence, four MAs, MA60 priority, strict delayed pivots/ties, no-lookahead, dynamic tolerance/ticks, source-family deduplication, bounded overlapping clusters, absent data, strength/direction separation, lifecycle and three-stage cases.
- Production Worker + actual isolated local D1 bindings: 7 Unlocked / 9 Locked checks. Includes cached readback, rejection of invalid publication, source outage fallback, anonymous denial and unchanged five-use quota after repeated hourly reads. Provider responses are explicitly synthetic test fixtures; no production write or real-source success is claimed.
- Chromium 390/430 × Midnight/Daylight: real F1 car and five prices, zone-click expansion, MA toggles, actual bar-range zoom, horizontal drag, Chromium touch pinch, OHLCV tooltip, no horizontal overflow, lazy chart and source-failure downgrade. One initial per-stock intraday GET; opening/closing detail adds no request.
- Screenshots are actual browser renders with an explicit synthetic-data banner, retained outside the branch.

Commands: `node --test --test-reporter=spec tests/premium-v28.test.mjs`; `node tests/premium-v28-mobile.cjs`; after each production build `TEST_VARIANT=unlocked|locked node tests/premium-v28-worker.mjs` in the corresponding checkout. No broad regression, all-market fetch, source-writer replay, production D1 mutation or scheduler re-enable is performed.
