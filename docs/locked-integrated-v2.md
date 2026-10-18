# Locked integrated hourly UI release

Base: Locked v19 `762c086ecd193272fe8a6cb5409e1650d1fe2aec`. Compact parent: `bf803b13f33fa2912c098d673b1a2e28f455ad76`.

Ported only existing one-tap and CDP summary V1 changes from `a78e2f6cb326fedebd444542b5a5d28257a31798`; scoped summary prices to the existing no-grouping hourly formatter.

Actual path: StockHome → MarketHeatmap.pickStock → existing guarded openStock/load; StockHome decision → MidnightF1 → summarizeCdpHour → CdpHourSummaryCard. No intermediate heatmap-picked card. Summary follows global CSS tokens. Compact technical status and decision ResonanceChart retained.

No changes to app/api, membership, Fugle/Yahoo providers, canonical candles, MA/CDP calculations, hosting manifest, database or scheduler.

Re-run: 71 focused checks pass; production build pass. Typecheck reports 145 existing errors, same count as compact parent; not a clean overall typecheck. Browser checks use local fixtures and cannot prove live market/member results.

Production rollback: saved Locked v19, preserve runtime configuration and DB; no migration or cache clear. Deployment remains gated on Source runtime verification.
