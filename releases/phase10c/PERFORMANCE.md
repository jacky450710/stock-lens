# Phase 10C performance checkpoint

Continuation from GitHub 591682ceafc18a3e390274a1bc26c4f42ec2172e.
The GitHub branch contains an older Site shell; apply adjacent patch to matching Unlocked Site source parent 879db2dfc81cbda67342af9fc3301f94319e9600. Preserve GitHub main and unrelated Site progress.

Unlocked Site source 81aace38e154ee80cf24ccde408d1b898d7a1abf, version 65, production deployment succeeded. Trial version 13 is the unchanged member/login wrapper, which embeds Unlocked after login. No Trial deployment in this round.

Existing API /api/institutional-anomaly?mode=phase10c now reads the existing D1 snapshot helper's compact Phase 10B UI projection (original ordered top 30 per side, trust subviews, original full counts). The first request on a new matching cohort uses the same Phase 10A and Phase 10B engine and atomically writes the verified projection; later requests require matching institutional, price, ranking and row dates. No 09/18 fallback or ranking-formula changes. Server-Timing reports each stage.

Before deployed version 64: curl HTTP 200, 23.708079 sec, Worker ranking read 16.044 sec. Phase10B diagnostic 24.606730 sec, Worker read 15.35 sec. Prior version 64 cold request 25.331319 sec.
After version 65 initial cache miss: HTTP 200, 23.694478 sec, Worker total 16.262 sec; rankingDatasetRead 16.262 sec, canonicalDailyRead 0.169 sec, canonicalPriceRead 0.387 sec, canonicalEtfReads 15.001 sec, second rankingPriceRead 0.455 sec, priceJoin/Phase10A signals/BUY-SELL sort/serialization each <0.1 ms at server timing precision.
After version 65 cache hit: HTTP 200, network end-to-end 7.511396 sec from this Work environment, Worker total 0.161 sec, cacheHit=1, JSON exactly equal to cache-miss response. Counts BUY 759, SELL 1031; controls 3293 BUY and 4771 SELL; dates 2026-09-24; no 09/18 fallback.
Browser desktop (1363px): from opening site to visible ranked card 10.205 sec, switching to anomaly after prefetch 12 ms. This is not a verified iPhone 1-3 sec render. Trial anonymous browser shows normal sign-in form. Authenticated Trial data/credits and iPhone viewport cannot be independently verified without member session and a mobile viewport.
Targeted tests 10/10 PASS. Build once PASS. Unlocked deployment once PASS.
