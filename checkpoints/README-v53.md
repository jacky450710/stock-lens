# Sites v53 P0/P1 checkpoint

Production Site: https://stock-lens-unlocked-jacky.jacky450710.chatgpt.site
Production version: 53
Production source commit: `11a76cd50b80e6af49f8eee77253e04a09719e15`
Trial Site version: 13; unchanged, authenticated users embed the unlocked core.

The three `stock-lens-sites-v53-source-sanitized.part-0*` files concatenate into the full source archive in numeric order:
`cat stock-lens-sites-v53-source-sanitized.part-0* > stock-lens-sites-v53-source-sanitized.tar.gz`
SHA-256: `b0d3d3a950030e866362f0a8e05d95ad39a9fe1cacf03979063ab2ead950a406`.
The archived source excludes .env files. The existing embedded Supabase publishable JWT was replaced with `process.env.SUPABASE_ANON_KEY` in the archived copy. No credentials were committed.

v53 improves Heatmap small-tile readability: each visible tile displays both stock code and full company name, dropping undersized tiles while retaining turnover-weighted areas.

**Outstanding P0 blocker:** Official TWSE 2026-09-24 MI_INDEX JSON turnover for 2308 / 2330 is 17,169,518,595 / 36,107,476,243 NTD. The parser and canonical record retain those exact values. The production market-flow summary snapshot still holds 15,597,190,000 / 32,205,745,000, with no TPEx rows. Forced refresh returns `official_data_pending` and keeps that snapshot. Sites Worker logs show the current TPEx daily-close OpenAPI redirects repeatedly to `/errors`; increasing its timeout from 18 to 45 seconds did not resolve it. The existing Supabase stock-source proxy does not support TPEx closing quotes. Heatmap turnover and full star-map X/Y rebuild remain FAIL / unverified. Do not claim this checkpoint fixes those values; an official TPEx source route reachable from the deployed runtime is needed before a complete two-market snapshot can replace the stale one.

Build: 1. Deploy: 1. No further source work was attempted after the out-of-scope source blockage.
