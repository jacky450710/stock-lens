# Sites v52 P0/P1 checkpoint

Production Site: https://stock-lens-unlocked-jacky.jacky450710.chatgpt.site
Production Site version: 52
Production source commit: `4ac6a27a6153a6a0329c0da8051317361c6e6441`

`stock-lens-sites-v52-source-sanitized.tar.gz` contains the deployed source tree with the prior embedded Supabase publishable token in `lib/market-source-proxy.ts` replaced by `process.env.SUPABASE_ANON_KEY`. `.env` files are excluded; no key or token value is saved. Continue from this archive, not older GitHub main.

The source change permits a refresh to rebuild the last available market session when the next trading day has not yet published. v51 UI removal of FundHealthBeta and same-day institutional flow remain in place. The stock analysis for 2308/2330 and official TWSE T86 rows match 2026-09-24. Star-map complete v2 displays 2026-09-24 with separate snapshot write time.

**Outstanding verification failure:** On 2026-09-25 07:46 Taiwan time, forced heatmap refresh still kept its old 2026-09-24 payload (2308 about 156 億; 2330 about 322 億), while the currently published official TWSE MI_INDEX shows 17,169,518,595 and 36,107,476,243 NTD respectively. The second stale layer is the TPEx quote completeness gate in market-flow summary: when the current TPEx response is missing/behind, it replays the old combined snapshot and blocks a newer TWSE payload. Treat heatmap and source-perfect star-map X verification as unresolved; avoid claiming PASS. This turn already used one build and one deployment.

Login Trial v13 remains published and embeds the unlocked core after sign-in; no authenticated Trial flow was tested.
