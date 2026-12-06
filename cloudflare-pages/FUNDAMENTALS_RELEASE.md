# Fundamentals release

Preserves Source read-only admission, signed Reader, Locked Gateway/member/quota boundaries; no database or NAS migrations/writes.

- Official full-market profile parsing now supports TPEx SecuritiesIndustryCode and projects only product data. Live bulk tables are memoized with original-dated verified fallback snapshots (TWSE 1,099 profiles, TPEx 897).
- Actual main business comes from identity-checked official MOPS company disclosures, cached across visits. The roster APIs do not publish this field. Bulk MOPS business requests timed out even at 120s; do not claim every company's prose was preloaded. Two dated official probe observations are retained as evidence-based fallback.
- Both-market official PE/PB/yield, server-only anonymous Yahoo crumb fallback, same-industry median/Q1/Q3, representative companies ranked by disclosed paid-in capital (not claimed market-cap leadership).
- Missing PE is not automatically a loss. Only sourced negative TTM EPS qualifies for loss labeling. Fiscal/YTD EPS is not substituted.
- TWSE historical PE comes from dated per-company BWIBBU reports. Min 20 genuine samples for position; partial window disclosed. TPEx historical route returned HTML/challenge, not verified JSON. TPEx historical bands remain unavailable rather than inventing a history or sending guessed endpoint retries.
- Compact responsive company card, 2x2 KPIs, peer comparison and history bands, actual revenue bars and compact MoM/YoY table. No blocking overlays.

Validation: 44 isolated data/security tests, 10 Source read-only tests, 195 shared-file parity/9 Locked boundaries, both production builds, real Chromium 390px light/dark layout checks. CI verifies exact Source/Locked deployments plus Source official fundamentals, R2 and anonymous refusal. Real authenticated member operations are not exercised by fixtures.
