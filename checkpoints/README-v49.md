# Sites v49 single-day institutional checkpoint

Production Site: https://stock-lens-unlocked-jacky.jacky450710.chatgpt.site
Production Site version: 49
Production source commit: `558504c1d0e315922e4ed4960275d11e71fee602`

`stock-lens-sites-v49-source-sanitized.tar.gz` contains the tracked production source tree with one credential-safe substitution: the previously embedded Supabase publishable token in `lib/market-source-proxy.ts` is replaced by `process.env.SUPABASE_ANON_KEY`. Set that runtime variable before using the fallback proxy from this checkpoint. No token value is stored in this checkpoint.

The GitHub `main` working tree is older than the deployed Sites source. Extract this archive to continue development; do not use the older `main` files as current production source. The login Trial Site v13 embeds the unlocked core after sign-in.
