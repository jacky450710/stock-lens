# One-tap heatmap and global-theme resonance preparation (locked)

Base: `762c086ecd193272fe8a6cb5409e1650d1fe2aec`. Branch: `fix/premium-locked-one-tap-theme`.

## Changes
- Canvas tile and accessible stock-list buttons call the existing `openStock` on first click. The intermediate `.heatmap-picked` card is removed.
- One existing StockHome analysis instance updates in place. Pending/loaded same-symbol clicks do not repeat the analysis POST; changing symbols retains the existing response-sequence guard. Mobile scroll is smooth, desktop uses nearest/auto, reduced-motion uses auto.
- Port the previously developed CDP hourly V1 card into this release's own MidnightF1. Its rules are unchanged from feature commit 395204a3ab8a14a9e34d5eb212d8c0c52c452f01. No new data request, provider or scoring formula.
- Remove the standalone preview theme state/button. The production card uses existing Premium tokens and global ThemeProvider; existing global header/Hero controls remain synchronized. No independent resonance switch.

## Local evidence — freshly rerun
- Production `npm run build`: PASS, with existing chunk-size/route-classification warnings.
- `tests/one-tap-browser.mjs --locked`: Chromium 390/430/1440, Light/Dark, actual Canvas clicks, same/in-flight duplicate suppression, same DOM instance, stable filters without market refetch, rapid switch race, reduced-motion. Zero runtime exceptions and zero production requests.
- `tests/cdp-hour-browser.mjs`: 390/430, both themes, seven synthetic scenarios, accordion and no overflow/external requests.
- 19 CDP V1 rule/card tests; heatmap proportional area and Taiwan color tests: PASS.
- Premium Admin and shared 60m chart regression suites: PASS. Unauthorized browser cannot mount StockHome or request analysis/heatmap.
- Full typecheck is NOT clean: 145 errors, identical to a fresh detached baseline after normalizing root paths and line numbers; zero new diagnostics. Mostly existing Cloudflare runtime/Deno typings and existing stock model types.
- Legacy `v2-membership.test.mjs`: 3/11 pass, 8 fail identically on baseline (outdated local schema/registration expectations). No membership code was changed. This legacy suite is not represented as passing.
- Existing Locked `intraday-yahoo.test.mjs`: 11/12 pass; provider-cooldown test fails identically on detached baseline. This task does not alter the API/cooldown and does not claim that failure resolved.

## Preview
Download `tools/one-tap-locked-preview.zip`, unzip and open `one-tap-ui-preview.html` in Edge/Chrome. No project/server installation. Click a heatmap stock once; use the global theme control, tabs and filters. `cdp-hour-v1-preview.html` shows the seven fixed synthetic rule scenarios, with no separate theme switch. Screenshots are included.

All preview data and trial identity are synthetic and visibly labeled. Fetch is replaced with in-memory responses and CSP `connect-src 'none'`; no production API, credentials or backend membership write is used. Minutes are deliberately unavailable in the full-page offline preview; rule/card cases separately use explicit synthetic fixtures. This is UI evidence, not live-market or production-secret verification.

## Unchanged safety boundary
No deployment, Site settings, Secrets, D1/schema/cache writes, Cron/scheduler, member data, Trial/Admin authorization, providers, daily/weekly/monthly/adjusted K or 60m algorithms modified. API/member/provider files and hosting settings are unchanged against the base.

## Deployment readiness / later authorization
Local UI and production build are ready for review; no deployment is authorized in this task. Existing typecheck/legacy failures above remain unresolved and must not be described as a fully green regression gate. The Locked pre-existing cooldown assertion needs review before claiming all source safety checks pass.

Before a later authorized deployment: re-confirm the exact existing target/version, deploy only this release's branch, retain its own source/member settings and fallback flags, and run one approved member/stock check. Rollback code to this base release if necessary; never clear D1 or treat code rollback as DB restore.
