# Stock Lens data reconciliation candidate

This candidate does not deploy either site, run a NAS job, or migrate D1.

- The existing NAS share quote remains first choice. For listed ETFs missing from it, use the dated, symbol-verified TWSE per-stock official closing table, with retained date and share units intact. A quote alone does not consume an analysis credit.
- For listed equities, reconcile the latest reported institutional row against a bounded, cached dated T86 read using the NAS foreign-inclusive definition and the official total. An exact-date correction wins over the shared page cache. Preserve the verified NAS calendar when it matches the request anchor, otherwise use the pre-existing official-calendar route. Do not manufacture missing dates.
- Treat prior-session minute candles as retained in individual views and ineligible for current-session double-burger classification. The NAS collector reserves priority for configured names and leading turnover in both markets. Existing time budgets and 429 stop remain unchanged; partial candles must not count a missing session close as completed.
- The NAS monthly fundamentals job overlays a dated and validated TWSE/TPEx OpenAPI snapshot in its existing SQLite table under a separate origin. It retains the historical MOPS archive and updates both compact screening and detail publications. This requires running the updated existing NAS monthly fundamentals job and waiting for Cloud Sync; pages alone cannot backfill it.
- Never silently replace historical vendor volume using the latest official quote. Disclose the same-day discrepancy where it affects interpretation, and continue computing historical volume ratios from a consistent series. Building a verified whole-history official-volume series is a separate step.

## Release gates

1. Compare both app trees and keep Locked membership and entitlement behavior intact.
2. After deployment and NAS republish, compare 0050 OHLCV, 2330 T86 shares, 15/60 K target vs per-stock session, and 3272/7782/8092 October revenue against the official sources. Recheck 6488 as an unchanged TPEx control.
3. Verify 0050 quote-only does not deduct quota, and that expired minute data remains visible but cannot count as a current stock-screen result.
4. Do not claim corrected production data until the version is live and a current-generation read passes.

## 0050 and technical chart follow-up

- Public production retest: primary, summary and quote returned 503; Yahoo day K ended on 2026-11-24 and the site's default published 15/60-minute reads did not have an ETF shard.
- On the candidate, the official current-session quote and recent day K can use bounded, date- and symbol-validated TWSE monthly reports. Recent fallback replaces the entire short series, not one row in a differently scoped volume series. The chart shows the exact fallback range. Captured official reports yield 78 bars spanning 2026-08-03 to 2026-11-25; last close NT$90.30 and volume 464,126,099 shares. This does not certify earlier or adjusted history. NAS remains first for published data; a missing listed-ETF minute shard can use the existing validated provider read with a source/date label and existing restrictions.
- The technical tab places volume analysis directly below the main K-line chart. KD has a fixed 0–100 scale, 20/80 guides, independently styled traces and recent crossover context. Analysis formulas and membership logic are unchanged.
- Verified browser render at 390 and 1280 px using the real app components and captured/route-tested 0050 responses; checked day, week, 15-minute and 60-minute switching. Before declaring production fixed, repeat on deployed Source and on an authorized Locked account, including quota behavior.
