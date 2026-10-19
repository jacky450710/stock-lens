# Full Locked V2 application on the private, database-free Probe

Base: `11d6cf64568740f0cf3803f40ea91080e45a393d`.
Only target: `appgprj_6ad569d4c89c8191a573bd4568f3bcda`.
Previous private v2: `3bbde853afc942e7380a17ede61c96d3dfb91c36`.

This is the full Vinext/React application and existing StockHome, CandleChart,
MA/CDP engines, heatmap and decision components. The home page uses the new
client-only synthetic transport; it does not use the old static Probe HTML and
does not create a mock member identity or grant member privileges.

## Isolation

- Hosting manifest targets only Probe, with d1/r2 null. No KV, services, queues,
  Workflow or Cron configuration. Generated Worker configuration has no bindings,
  variables, migrations or scheduled triggers.
- Remove the Drizzle configuration and disable the schema-generation command.
  The existing historical SQL files are retained in source but neither declared
  nor packaged. `dist/.openai` contains only hosting.json; the archive has no SQL.
- All server `/api`, `/internal`, `/mcp`, `/admin`, `/account` and member-preview
  paths return 503. All non-GET/HEAD actions return 503. Route-local API wrappers
  independently deny access. No session, registration, quota or Admin operation
  can run. Scheduled events are no-ops.
- Browser synthetic transport never invokes the native fetch implementation. It
  returns marked in-memory market examples and refuses member/Admin/Writer paths.
  The actual server APIs remain denied even though the UI has local fixture data.
- CSP sets connect-src none and form-action none. The worker has no external fetch
  path; real Source, Fugle, Yahoo and member services are not invoked.
- Suppress the install/service-worker feature, periodic hourly/summary polling,
  persisted synthetic quote cache and old persisted-stock reads in this mode.
  Theme/tab preferences keep their existing non-sensitive browser-only behavior.
- No environment variables or Secrets are required. Existing member and analysis
  source remains preserved for later reviewed integration; this build identity
  cannot authenticate members.

## Verification actually run

- Selected boundary/analysis regression suite: **63/63 pass**. Includes all actual
  route-local API handlers, unknown/encoded API paths, methods and direct Worker
  denial before router/storage, synthetic OHLCV publication and finite MA60.
- Actual built local workerd: homepage HTTP 200; direct `/api/member` HTTP 503.
- Chromium against the actual built local workerd, not an intercepted HTML mock:
  390/430/1440px, day/night, heatmap and full stock tabs, 60-minute SVG, MA60 and
  decision CDP-hour summary all render. Zero JS exceptions, no external requests,
  no server API requests from the synthetic UI, no horizontal overflow.
- Final production build passes. Generated asset/binding/migration preflight
  passes. Root Typecheck still has 143 pre-existing diagnostics (two fewer than
  the parent after removing Worker D1/Fetcher declarations); no new diagnostics in
  changed application/probe files. It is not reported as a clean Typecheck.
- First attempts exposed a wrong test button label and a Worker-only registry
  entry without a route.ts. Test expectations were corrected; successful runs
  above are the final results. Node-native vinext start cannot import cloudflare:
  modules; actual local verification therefore uses workerd, matching deployment.

```sh
npm run build
node scripts/locked-v2-preflight.mjs
node --test tests/probe-no-db.test.mjs tests/premium-v28.test.mjs tests/cdp-hour-summary.test.mjs tests/intraday-chart-presentation.test.mjs tests/chart-presentation-regression.test.mjs tests/market-heatmap.test.mjs
WRANGLER_SEND_METRICS=false node_modules/.bin/wrangler dev --config dist/server/wrangler.json --local --port 8921 --ip 127.0.0.1
node tests/probe-ui-browser.mjs
```

## Publication and remaining limits

Before publishing, native tools confirmed owner-private access, zero environment
entries, no D1 binding/tables and no automations. Only this Probe can be saved and
privately deployed, once. No V1/Unlocked/Source mutation or database operation is
part of this work. The other local source baselines remain unchanged.

The Sites source repository and GitHub development branch are different Git
histories. A source-only integration commit may join the prior Probe history and
the reviewed GitHub commit with the same tree, allowing a fast-forward source push
without rewriting Probe history. Save uses that exact pushed source commit and
the matching unchanged build artifact. Credentials are transient hidden stdin only.

Hosted visual/API verification must be reported separately from local acceptance.
If Codex networking blocks the private URL, platform deployment success does not
turn the local browser test into hosted browser evidence. Do not retry a blocked
connection or change audience/CORS/Auth.

This is not an enabled membership service or real market-data site. Future member
activation requires separately authorized, verified isolated storage, proper UUID
Admin provisioning and hosted security tests. Real market access requires its own
lawful credential/source grant and integrity acceptance. None is enabled here.
