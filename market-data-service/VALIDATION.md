# Phase 1 驗收紀錄（2026-10-16）

本輪只執行本地 Wrangler／D1、隔離 SQLite 及一次官方公開取數。
沒有 Cloudflare 正式部署、資源建立、Premium 連線、正式資料匯出或排程變更。

| 項目 | 實際結果 |
| --- | --- |
| 官方來源 | TWSE MI_INDEX，`date=20261014&type=ALLBUT0999&response=json` |
| 取數 | HTTP 200，JSON，回傳日期 2026-10-14；未重試 |
| 原始資料 | 1,381 筆 |
| 既有 OHLCV Gate 通過 | 1,244 筆 |
| 官方無 OHLC、明確排除 | 7 筆：020011、020012、020032、020036、1423、2321、5906 |
| 超出既有純數字代號範圍 | 130 筆 |
| 漲跌／前收 | 沒有日期可驗證的前期快照，保留 null；completeness=partial |
| 官方資料寫入 | 未執行；這次官方測試只做取數與驗證 |
| 本地 migration | Wrangler local D1 成功 |
| 本地 HTTP 整合 | 63 筆固定 fixture，15 筆含大型 JSON；不是正式行情 |
| 批次與續跑 | 每批最多 25 筆；第 25 筆後停止並重啟 Worker，從 checkpoint 繼續 |
| 故障 | 寫入後、checkpoint 前中斷，可冪等續跑；模擬 1102 後停止該工作 |
| 不可變 | UPDATE／DELETE／REPLACE 拒絕；未發布版本不可讀 |
| Reader | 跨頁 version、ordinal、逐列 SHA-256、最終 hash chain 與 Premium wrapper 通過 |
| 認證 | 未授權、偽造前端身分、錯誤角色、重放、限流及預設停用測試通過 |
| 備份 | Wrangler local SQL export；4 張市場表的明確 allowlist |
| 加密／還原 | AES-256-GCM，8 個分片；新隔離 SQLite 的 schema／筆數／內容雜湊／發布 root 全部一致 |
| 損毀測試 | 錯誤金鑰、密文改動及重複目的地均被拒絕 |
| 大型 JSON | Reader、SQL、加密及還原後完整相同，無截斷 |
| Focused tests | 11/11 通過（各項包含多個斷言） |
| Typecheck | 通過 |
| Build | Wrangler dry-run 通過；約 35 KiB 未壓縮／11 KiB gzip，未上傳 |

本地 fixture 整合的資源紀錄（非 production benchmark）：

- 63 筆資料的 Writer／verify／publish step 計數：704 rows read、223 rows written。
- 最大 25 筆寫入 step：36 SQL statements；另外需計入認證／清理及最後狀態存取。
- 3 個寫入 step Wall time：50／41／29 ms。這不是 CPU time。
- D1 邏輯空間：765,952 bytes；SQL dump：242,287 bytes；8 個 32-KiB 上限分片。
- CPU／記憶體：未量測，不宣稱符合正式免費方案 CPU 預算。
- Free／Paid 實際額度及定價需於下一階段依帳戶核對；本輪沒有啟用計費服務。

本地測試期間發現 Wrangler 選表 SQL dump 不含 triggers；目前由加密 manifest
保存原始 DDL 與 schema hash，還原時補回，再驗證寫入保護仍然有效。
一致性範圍是停止唯一 Writer 後的本地匯出，加上已發布版本的不可變規則，
不代表 Sites 備份能力或已完成線上 production 備份驗收。

所有原始回應、SQL、加密物件、測試金鑰及 SQLite 都留在 ignored 本地目錄，
未提交 GitHub。本紀錄只有驗收結果與公開統計，不含備份內容。
