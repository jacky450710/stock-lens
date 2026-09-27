# ETF V1 production checkpoint · 2026-09-27

This branch continues `checkpoint/etf-holdings-repair-20260923` without changing the older `main`. The actual deployed Unlocked Site is a separate existing Sites source repository, commit `9498f4c44db2cb3720725746fd2f4b3815c3bcb3` (production version 59). The existing Trial Site source `d8be3709ff0a61d4f86faea5d05434919ff1c7b2` (version 13) embeds that Unlocked core after its own login gate; it was redeployed unchanged. This GitHub tree retains its older application shell, so this branch records the ETF V1 source changes and release linkage; it is not a replacement for the complete Sites source repository.

Changes: canonical `app/api/etf-flow/route.ts` returns independently complete current and previous snapshots, metadata and canonical weight changes. `lib/etf-verified-snapshots.json` contains only the issuer-verified September 23 and 24 full snapshots for the four ETFs, used as a dated fallback when issuer requests fail. `components/stock/etf-ranking.tsx` and `lib/etf-view.ts` are the production ETF panel and guarded UI model. `etf.css` is the production panel's scoped responsive stylesheet; production adds it to `app/globals.css`. The existing Sites market hub mounts the panel under Ranking → ETF 個股動向.

Verification: canonical ETF tests 10/10, ETF UI model tests 5/5, each fund's top three displayed holdings checked against canonical snapshots. The 0050 and 0056 snapshots have 50/50 stocks per date, 00878 has 29/29, and 00981A has 50/50. No partial changes feed is used. The unrelated original flow-analysis tests have three existing failures; those files were unchanged in the Site checkout.

Sites: https://stock-lens-unlocked-jacky.jacky450710.chatgpt.site and https://stock-lens-trial-jacky.jacky450710.chatgpt.site. Both retain their previous public audience. Production build ran once for the changed Unlocked core; Trial reused its archived version and existing login/usage controls.

## Phase 9.5B — ETF resonance UI · 2026-09-27

Unlocked production Site source commit `cca4466d89032d7ef3e2eaef1e558fcb11270c05`, archived Site version 60. Trial retains Site source commit `d8be3709ff0a61d4f86faea5d05434919ff1c7b2`, archived version 13: its login and usage gate embeds the updated Unlocked core. Both existing public Sites were deployed once this round; one Unlocked production build ran.

The GitHub release branch continues `checkpoint/etf-resonance-20260927`. It records the unchanged canonical resonance Data Layer, guarded API-to-resonance adapter, ranking panel and cards, responsive CSS, targeted tests, and the minimal market-hub integration patch. Apply `market-hub-resonance.patch` in the separate full Sites source repository: this GitHub tree still contains the older application shell and should not be treated as an entire Site checkout. No score or alternate change logic was introduced.

Verification: 2454 added by four ETFs, 2303 reduced by four, 2345 mixed, and 2308 active/passive added; UI values reconciled to issuer-verified archived canonical snapshots. Site targeted ETF/institutional/heatmap/anomaly tests 15/15; GitHub release resonance/ETF tests 16/16. Responsive CSS uses a two-column filter and stacked holding lines at widths below 760px. A real iPhone viewport could not be inspected in the preview environment; mobile-device visual verification remains open.
