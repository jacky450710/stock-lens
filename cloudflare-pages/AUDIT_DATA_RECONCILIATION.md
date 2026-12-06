# Stock Lens data reconciliation candidate

This candidate does not deploy either site, run a NAS job, or migrate D1.

- The existing NAS share quote remains first choice. For listed ETFs missing from it, use the dated, symbol-verified TWSE per-stock official closing table, with retained date and share units intact. A quote alone does not consume an analysis credit.
- For listed equities, reconcile the latest reported institutional row against a bounded, cached dated T86 read using the NAS foreign-inclusive definition and the official total. An exact-date correction wins over the shared page cache. Preserve the verified NAS calendar when it matches the request anchor, otherwise use the pre-existing official-calendar route. Do not manufacture missing dates.
- T86 更正處理程序（2026-12-06 定案，Q1=A／Q2=B／Q3=B／Q4=A）：每次 NAS 匯出前，僅比對最新交易日全市場 T86（先經正規化為 NAS 外資含自營商口徑、驗算總計後再比對，不得直接比原始欄位）。已驗證的更正以獨立 origin（`TWSE-T86-correction`）寫入 `institutional_corrections` 疊加，絕不改寫 `institutions` 原始列與已發布世代檔案；稽核基準為台帳含更正 origin，區間合計以更正後數值重算。網站端即時覆蓋：`reconciledNasInstitutional` 以同日同代號的已驗證更正列取代該日 NAS 列並設定 `officialReconciledDate`，`sharedStockInstitutional` 依三斷言 splice；官方更正 NAS 值為合法覆蓋，兩次官方讀數互斥仍拋 `INSTITUTIONAL_DUPLICATE_DATE_CONFLICT`。更正時以 `discardIncompleteDay`／`officialPublicRead.invalidate` 失效指定日期快取，不得等 900 秒自然過期。官方讀取失敗（401／403／429／逾時）時該次匯出標示「未完成更正比對」，絕不靜默放行。
- 回補範圍（Q2=B）：當前世代 60 日窗口內所有經檢測確認的官方更正一併回補，同一次重發世代納入；窗口外歷史更正另立回補案。
- Treat prior-session minute candles as retained in individual views and ineligible for current-session double-burger classification. The NAS collector reserves priority for configured names and leading turnover in both markets. Existing time budgets and 429 stop remain unchanged; partial candles must not count a missing session close as completed.
- The NAS monthly fundamentals job overlays a dated and validated TWSE/TPEx OpenAPI snapshot in its existing SQLite table under a separate origin. It retains the historical MOPS archive and updates both compact screening and detail publications. This requires running the updated existing NAS monthly fundamentals job and waiting for Cloud Sync; pages alone cannot backfill it.
- Never silently replace historical vendor volume using the latest official quote. Disclose the same-day discrepancy where it affects interpretation, and continue computing historical volume ratios from a consistent series. Building a verified whole-history official-volume series is a separate step.

## Release gates

1. Compare both app trees and keep Locked membership and entitlement behavior intact.
2. After deployment and NAS republish, compare 0050 OHLCV, 2330 T86 shares, 15/60 K target vs per-stock session, and 3272/7782/8092 October revenue against the official sources. Recheck 6488 as an unchanged TPEx control.
3. Verify 0050 quote-only does not deduct quota, and that expired minute data remains visible but cannot count as a current stock-screen result.
4. Do not claim corrected production data until the version is live and a current-generation read passes.
5. 更正世代上線後，須以當前世代讀取驗證更正值（例如 2330／2026-11-25 投信 4,791,400 股），並記錄受影響代號清單；未通過前不得宣稱生產資料已更正。

## 0050 and technical chart follow-up

- Public production retest: primary, summary and quote returned 503; Yahoo day K ended on 2026-11-24 and the site's default published 15/60-minute reads did not have an ETF shard.
- On the candidate, the official current-session quote and recent day K can use bounded, date- and symbol-validated TWSE monthly reports. Recent fallback replaces the entire short series, not one row in a differently scoped volume series. The chart shows the exact fallback range. Captured official reports yield 78 bars spanning 2026-08-03 to 2026-11-25; last close NT$90.30 and volume 464,126,099 shares. This does not certify earlier or adjusted history. NAS remains first for published data; a missing listed-ETF minute shard can use the existing validated provider read with a source/date label and existing restrictions.
- The technical tab places volume analysis directly below the main K-line chart. KD has a fixed 0–100 scale, 20/80 guides, independently styled traces and recent crossover context. Analysis formulas and membership logic are unchanged.
- Verified browser render at 390 and 1280 px using the real app components and captured/route-tested 0050 responses; checked day, week, 15-minute and 60-minute switching. Before declaring production fixed, repeat on deployed Source and on an authorized Locked account, including quota behavior.
