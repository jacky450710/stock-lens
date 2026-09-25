# Sites v56 canonical institutional ranking checkpoint

Production Site: https://stock-lens-unlocked-jacky.jacky450710.chatgpt.site
Production version: 56
Production source commit: 58cb61833af3ac12738d6e55646608db77789011
Trial Site: https://stock-lens-trial-jacky.jacky450710.chatgpt.site
Trial version: 13; unchanged; authenticated Trial embeds unlocked core.

The five stock-lens-sites-v56-source-sanitized.part-0* files concatenate to the full source archive:
`cat stock-lens-sites-v56-source-sanitized.part-0* > stock-lens-sites-v56-source-sanitized.tar.gz`
SHA-256: fe61083c00bd348eef5909d0070b8c080636c5967c61ab2a41e6349651c0e6f7

The archive is git-tracked Site source at v56, excluding environment files and built output. The previously embedded Supabase publishable JWT is replaced with process.env.SUPABASE_ANON_KEY in this GitHub backup. No secrets are included.

Ranking root cause: stale independent institutional anomaly summary dated 2026-09-18 was displayed as today's abnormal buying while the stock page read the official 2026-09-24 canonical day. v56 projects both daily and abnormal ranking from the same latestInstitutionalDay records as the individual page; verified history is required for abnormal scores. The 9/24 snapshot has 1,843 daily records and zero eligible abnormal records because current full history does not pass verification. No historical backfill was attempted.

Official TWSE T86 2026-09-24 anchor 6770: foreign -42,587,441, trust -4,000, dealer -2,225,365, total -44,816,806 shares; canonical and ranking match. The example individual values in the user request differ from the current official report and deployed stock API. See official T86 before treating those example values as authoritative.

Build: 1; deploy: 1.
