# ETF resonance independent disclosure dates

Existing Site source commit: 51bc69698611b8ec1d0ce8a02c33018e8edfbf1a (Unlocked version 71). Apply the accompanying patch to that Site source. This checkpoint branch has an older Site shell, so the production change is recorded as a release patch rather than overwriting unrelated production code.

The first false condition was Phase 9's exact shared previous/current date-pair grouping. All four canonical API responses passed their per-ETF two-period completeness guard, but the date grouping excluded two ETFs and the readiness wrapper threw. This patch uses each independently verified ETF pair and retains its own dates on each resonance holding; comparisonFrom/To bound the set's outer date span. It does not alter issuer adapters, holdings parsers, the two-date weight comparator, or direction/ranking formula.

Production response dates: 0050 and 0056 each 2026-09-24 / 50 to 2026-09-29 / 50; 00878 2026-09-23 / 29 to 2026-09-24 / 29; 00981A 2026-09-23 / 50 to 2026-09-24 / 50. Each passed canonical verified(). Real response computation included all four, excluded none. 2454 changed from added to mixed (0050 -0.44pp, 0056 -0.11pp, 00878 +0.10pp, 00981A +0.08pp); 2303 remains reduced; 2345 changed from mixed to reduced.

Targeted ETF tests: 7/7 PASS. One build and one deployment to existing Unlocked Site. Production UI visibly displays the ETF resonance cards and not the incomplete-data message. Institutional ranking remained 2026-09-29 BUY 854 / SELL 983; full snapshot remained 97 chunks, 854 / 983, duplicates 0. Signal History V1A code and D1 ledger were not modified. Trial shell was not republished and returned HTTP 200.
