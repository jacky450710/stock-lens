# Stock Lens v58 Sites source checkpoint

Published Site: https://stock-lens-unlocked-jacky.jacky450710.chatgpt.site (v58)
Trial wrapper: https://stock-lens-trial-jacky.jacky450710.chatgpt.site (v13; embeds the live unlocked core)
Sites source commit: 2653bf197553e130e3762e958736fd837979f9bc

Complete v58 Site source is stored as `stock-lens-sites-v58-source-sanitized.part-00` through `part-04`. Reassemble: `cat checkpoints/stock-lens-sites-v58-source-sanitized.part-* > stock-lens-sites-v58-source-sanitized.tar.gz`; extract: `tar -xzf stock-lens-sites-v58-source-sanitized.tar.gz -C <target>`.

SHA-256: 80212d31a4fd02849ba352fd818ac311b9677eac50ad474735eddb953c1cd230

The embedded Supabase publishable token in `lib/market-source-proxy.ts` is replaced by `process.env.SUPABASE_ANON_KEY || ''` in the archive; `.env` and secrets are excluded. v58 modifies only Heatmap tile label rendering and label CSS. The treemap weights and layout are unchanged.
