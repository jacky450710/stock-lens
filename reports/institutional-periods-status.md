# Institutional display / periods
Base V41. Only lib/flow-analysis.ts and components/stock/fund-health-beta.tsx changed in production.
Display shares/1000 rounded symmetrically to integer lots, thousands grouping and signed values. Storage untouched.
Periods 5/10/20/30 use one existing helper and only canonical rows. Require independently verified institutional calendar; missing calendar/date/value returns null. Raw totals summed before display rounding.
Current production resolver still has no verified calendar, so numeric periods are unavailable. This is not a backfill completion. 1101 live saved response has one day, 2026-09-18. 2308/2330/6488 tests use saved genuine canonical fixtures, not new live verification.
6 targeted tests PASS: formatter, all period sums and missing-day rejection (explicit synthetic unit calendar), four symbol rendering tests. Numeric production periods remain UNVERIFIED/unavailable. No additional fetch, external API, data source, storage writes, or anomaly calculation. No whole-page timing measurement.
Trial V13 iframe shares Core. One build and one deployment planned. Final deployment result in conversation.
