# Phase 5 checkpoint

Baseline: main V34 / checkpoint-phase5-v34. Existing Trial V13 embeds the same main Core; no Trial/Auth/quota source changes.

## Confirmed causes
- Historical FinMind foreign dealer enum is Foreign_Dealer_Self, while the old stock adapter requested Foreign_Dealer. Missing rows were also converted from empty string to zero.
- Replay used current volume for every historical date and retained only 20 sessions including today (19 baseline observations).
- Zero variance synthesized +/-3 sigma. Incomplete weighted components were renormalized into a misleading complete score.
- Institutional score used maximum individual score. Institutional UI filtered any investor direction and then selected an individual result, so one stock could appear on both institutional sides.
- 4104 on 2026-09-10 in the captured real history: foreign +358186, trust 0, dealer -18697; total +339489. The investor types must not be conflated. Independent new total Z=10.2271584, dealer Z=-2.5032154. These are captured pipeline records, not a new direct official raw fetch.

## Shared implementation
- institutional-anomaly.ts: signed candidates, canonical day dedup, 20 prior valid observations, total series, normalized components and statuses.
- institutional-canonical.ts: date/symbol join of stock chips and canonical bars; shares/TWD; FinMind/official enum alias; four flattened institutional records.
- institutional.ts: additive official source and aggregate-foreign metadata; existing display amounts unchanged.
- institutional-anomaly-snapshot.ts and /api/institutional-anomaly: persistent per-stock derived snapshot, SHA-256 input revision, in-flight dedup, memory cache and aggregate read of available snapshots at one institutional date.
- Stock responses and existing anomaly ranking consume the same result. No separate formula or new ranking UI. Old anomaly cache is not reused. Regular rankings/market/Kline/Auth retained.

Snapshot version: institutional-v2-2026-09-14. Key: version + stock; payload revision covers full canonical history. Only changed history/date/version causes recomputation. Snapshot population is incremental from available stock histories; NOT a claim of full-market coverage or a new full-market collector.

## Formula
Population standard deviation on 20 finite prior observations, excluding today. Insufficient history or zero variance => null Z and score, explicit status. Participation=abs(net shares)/same-day traded shares*100.
Z component=min(100,abs(Z)/3*100); participation=min(100,participation/5*100); continuity=same-direction days/5*100; acceleration=max(0,delta*sign(today))/max(1,abs(recent5),abs(today)*5)*100 capped100.
Liquidity=min(1,todayShares/500000,todayTurnover/20000000,mean20Shares/500000,mean20Turnover/20000000)*100. Missing liquidity evidence => no score.
Weighted 35/25/20/10/10 result multiplied by liquidity/100 to suppress thin-stock extreme signals. All constants centralized. Candidate needs signed net and corresponding Z>=1.5 or <=-1.5. Positive net with negative Z is possible relative to history, but is not an abnormal-buy candidate.

## Verification
48 targeted regression tests passed before final additive official metadata; rerun included in final handoff. Numerical audit: reports/phase5-numeric-audit.json, ten captured real stocks plus 4104 2026-09-10. Eight of ten had computable total score; 2317/2303 older snapshots lacked complete turnover and remained MISSING_DATA. 4104 trust ZERO_VARIANCE is correct, not zero score.
No all-market official raw re-audit. No fresh Trial login/quota end-to-end verification. Phase3 adjusted-data source restriction unchanged. Existing Typecheck failures in Cloudflare bindings/live-price remain; build checked separately. Existing stock endpoints before deployment took 10.3-25.3 seconds from this environment; no claim of iPhone 3-second compliance.

FinMind enum reference: https://finmind.github.io/tutor/TaiwanMarket/Chip/
