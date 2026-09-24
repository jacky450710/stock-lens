# Sites v51 stock analysis UI checkpoint

Production Site: https://stock-lens-unlocked-jacky.jacky450710.chatgpt.site
Production Site version: 51
Production source commit: `6d7f94c810a56ff233cca5d6029c5976c63628a1`

`stock-lens-sites-v51-source-sanitized.tar.gz` contains the complete deployed source except that the prior embedded Supabase publishable token in `lib/market-source-proxy.ts` is replaced by `process.env.SUPABASE_ANON_KEY`. Configure this variable for the fallback proxy. `.env` files are excluded. No API key or token value is stored.

This version removes the `FundHealthBeta` component from the stock-page JSX only; its source, institutional API, calculations, single-day panel, and star-map data remain. The star map now displays `snapshotUpdatedAt` for its actual snapshot write, independently of the institutional data date and upstream fetch time. Verified on live 2308: fund-health card absent, same-day flow panel present, star-map date 2026-09-24 and update time 18:57:25 Taiwan time.

This continuation branch follows v50 because GitHub main remains older than the production Sites source. Trial v13 continues embedding the unlocked core after sign-in.
