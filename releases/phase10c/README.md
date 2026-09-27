# Phase 10C production integration checkpoint

Continuation from eeb44a2c939d58f910069a3eb0223d5a0d1a8118.
The GitHub checkpoint is an older shell than the live Sites source. Apply the adjacent patch to the matching Unlocked Site source parent b98de89b738ff05e7966b454b9a861b9d06dec97; do not replace GitHub's older shell files with entire newer Site files.

Unlocked Site source: 879db2dfc81cbda67342af9fc3301f94319e9600 (version 64, published).
Trial Site: existing version 13 republished, existing login and iframe wrapper preserved. Trial iframe loads the same Unlocked live core after authentication.

Existing entry: MarketHub -> Ranking -> AnomalyRanking. Former source: /api/institutional-anomaly -> readInstitutionalRanking() -> old records/selectAnomalyRanking(). New source: same API ?mode=phase10c -> readAnomalyRankingV1() -> existing canonical Phase 10B dataset. The UI shows the first 30 original ranked rows of each direction. No Phase 10A or 10B scoring change.

Targeted tests: 8/8. One build: PASS. Production API 200; date 2026-09-24, BUY 759, SELL 1031. Top BUY: 3293, 2727, 2031; Top SELL: 4771, 2812, 2317. Live Unlocked browser cards matched the first three API entries of each side; clicking 4771 opened existing stock analysis; 2317 ETF signal rendered; ETF [] rows stayed visible. No 2026-09-18 fallback.
Performance: first observed server-side uncached GET 25.331319 seconds, 133360 bytes. Prefetch begins on ranking mount; cold first usable render can still be delayed by the existing full Phase 10B computation.
Trial anonymous browser showed the expected login gate; authenticated post-login anomaly UI cannot be independently verified without an authorized Trial login. Browser viewport was desktop (1363 px); iPhone viewport could not be directly validated in this checkpoint.
