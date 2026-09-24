# Sites v50 star-map freshness checkpoint

Production Site: https://stock-lens-unlocked-jacky.jacky450710.chatgpt.site
Production Site version: 50
Production source commit: `296e5ef9e53346b09f7b59d6b49dcbc6f3252d7f`

`stock-lens-sites-v50-source-sanitized.tar.gz` contains the deployed source with the preexisting embedded Supabase publishable token in `lib/market-source-proxy.ts` replaced with `process.env.SUPABASE_ANON_KEY`. Configure this runtime variable for fallback proxy use. No credential value is included. The `.env` files are excluded.

The star map now checks the same TWSE/TPEx single-day institutional freshness resolver as individual stocks and only rebuilds a complete snapshot after both markets match. Sectors with incomplete ten-day windows are omitted from the Y-axis plot. D1 `star-map:complete:v2` has 2026-09-24 data. Known display caveat: the star-map UI's displayed update time still reflects the upstream market-flow `fetchedAt`, which precedes the v2 snapshot write time.

GitHub main is older than the deployed Sites source. This branch continues v49. Trial v13 embeds the unlocked core after login and has no code changes here.
