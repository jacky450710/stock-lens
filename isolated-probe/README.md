# Phase 2E — database-free owner-private UI probe

Target: `appgprj_6ad569d4c89c8191a573bd4568f3bcda` only.
Base: `b36f54b624551f09515cf4e039583b592b826b02`.
This is not a membership site, not a market data service, and not a D1-isolation test.

Reused unchanged: CandleChart, CdpHourSummaryCard, PremiumRaceCar, heatmapLayout,
Midnight Mint tokens, resonance styles. `generate-fixture.ts` evaluates only the
existing synthetic QA fixture and pure indicators/presenter locally. Its generated
JSON is explicitly synthetic; no true prices, users or trial credits are supplied.

Build: `node isolated-probe/build.mjs` from the repository root after installing
the existing root dependencies. Generate fixtures only if needed with the existing
`tsx` runner: `node_modules/.bin/tsx isolated-probe/generate-fixture.ts`.
Tests: `node --test --test-isolation=none isolated-probe/tests/safety.test.mjs`.
Local preview: `node isolated-probe/serve.mjs`; browser QA:
`node isolated-probe/tests/browser.mjs` (requires local Chromium).

The emitted self-contained Worker has no env argument, imports, database bindings,
secrets, fetch client, remote assets, polling, background tasks or storage access.
CSP blocks network connections, forms, workers and external scripts/styles.
`/api` and all `/api/*` return 503 `ISOLATED_UI_ONLY` for every method; all other
non-root routes return 404, root mutation requests 405. Header spoofing cannot
unlock any route. Member entry is disabled, no registration/login/admin is provided.
The platform owner-private gate remains unchanged; application APIs also deny.

Deploy only `build/server/index.js` and `build/.openai/hosting.json` in the artifact.
Do not package the repository root manifest, database migrations or app server.
This branch's root app remains unchanged and MUST NOT be deployed to the Probe.
A dedicated minimal source tree is synchronized to the Probe's source repository;
its SHA differs from this GitHub branch and is reported separately.

Local acceptance: 12 safety tests; six Chromium render combinations (390/430/1440,
day/night), heatmap selection and chart zoom, zero page exceptions, zero external
requests. Each navigation loads only the document (no API/asset calls).
These results do not prove production runtime access, membership, true market data,
or database isolation. No D1 readiness or full Locked launch is claimed.

Rollback: redeploy the Probe's saved static v1 only if necessary, preserving private
access. No D1 rollback or migration is involved. No production Site is modified.
