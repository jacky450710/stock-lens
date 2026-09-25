# Stock Lens v57 Sites source checkpoint

Published Site: https://stock-lens-unlocked-jacky.jacky450710.chatgpt.site (v57)
Trial wrapper: https://stock-lens-trial-jacky.jacky450710.chatgpt.site (v13; embeds the live unlocked core)
Sites source commit: 634314ddac5f80d8da9cc9ca750f1404b6cf42e2

The complete v57 Site source is stored as `stock-lens-sites-v57-source-sanitized.part-00` through `part-04` in this directory. Reassemble with `cat checkpoints/stock-lens-sites-v57-source-sanitized.part-* > stock-lens-sites-v57-source-sanitized.tar.gz` and extract with `tar -xzf stock-lens-sites-v57-source-sanitized.tar.gz -C <target>`.

SHA-256 of the reassembled gzip: a19659881e31dfa84c1dd632ca9bf8a75c5002651e014cb67332dae850fe80ee

The embedded publishable Supabase token in `lib/market-source-proxy.ts` was replaced by `process.env.SUPABASE_ANON_KEY || ''` before archiving. No `.env` or secret values were added. The v57 change only updates Heatmap tile label rendering in `components/stock/market-heatmap.tsx`; turnover layout and weights remain unchanged.
