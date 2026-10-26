# 持久化第二輪：正式啟用準備與阻礙解除

接續 Draft PR #62 / `c542a2bfbe3b64cb33b5c22c08d93f51e8cdc7c4`。沒有重做第一輪 Writer / checksum / publication / Reader 閉環。本輪確實新增單日試跑限制、舊工作保護及擁有者前景續跑程式；正式部署 / 設定 / D1 資料均未更動。

## 1. 正式 D1 復原能力：BLOCKED

本輪一次核對 Sites 工具清單與官方 skill storage contract，沒有備份 / 匯出 / PITR / 隔離還原工具。可用的 DB 操作只有 `read_database_overview` 與有界 `read_database_table_rows`；它們不能匯出完整 schema / indexes 或執行隔離還原。停止重複探索，未嘗試自行掃表充當備份。

這只證明目前連接器缺少該能力，不代表平台內部必然沒有備份。應由 **OpenAI Sites 平台維運** 確認正式管理介面，或執行平台內部備份與隔離還原。Database viewer 並非備份功能，沒有證據顯示其提供 Export / Restore 按鈕。

已準備可一次提交至 [OpenAI Help Center](https://help.openai.com/) 的精確請求：[`sites-source-d1-recovery-request.md`](./sites-source-d1-recovery-request.md)。需要限定原 Site / `DB` 的一致性全庫備份、完整 schema / indexes / migration journal、加密保存、隔離復原對帳、備份版本與可執行原庫還原步驟。不是要求新 Cloudflare Token，也不要求新應用資料庫。未代使用者傳送支援訊息。

## 2. 本輪正式唯讀發現

安全 metadata 及查核時間見 [`native-persistence-round2-runtime.json`](./native-persistence-round2-runtime.json)。

- Source 仍 v61 / Revision 23，實際 source `b48b9386bd27cf593d4e4fee3a0a495f71083cdd`。
- Locked 仍 v32，source `2533646d0405679c83b349ed109b6289c01b2be8`。
- 兩站各僅一個允許 viewer，無群組、無外部 viewer，呼叫者 owner。沒有變更 audience。
- `SOURCE_UPDATER_ENABLED` 不存在，預設關閉；owner identity 已配置，recovery proof 未配置，backend task secret 未配置；診斷仍為 `0`，原 linked Automation 關閉。
- Source binding `DB` 及既有表存在。只讀取 `market_snapshot_jobs` 第一頁，7 筆、無截斷、沒有下一頁；沒有讀取會員表。
- **真實未完成工作**：價格 `cursor=2026-10-19`、`stage=fetch`、上一 effective day 10/16、無 work checkpoint；法人 `cursor=2026-10-14`、`stage=materialize`、有 work checkpoint。兩個狀態為 partial，並非目前掛著 resource_exceeded。
- 上述是工作游標 / checkpoint 狀態，**不能視為目前正式報價最新日期**，更不能宣稱已完成 10/19 或 10/14 法人發布。

## 3. 實際修復

| 程式 | 本輪變更 |
| --- | --- |
| `lib/source-update-host.ts` | 支援 server-only `SOURCE_UPDATER_PILOT_DATE`；驗證真實日期、已完成時間界線、14 日試跑範圍；同時限制擁有者與已簽章 backend 入口為單日 TWSE 價格 / T86。客戶端仍不能指定日期、dataset 或 SQL。 |
| `lib/source-update-cycle.ts` | 單日試跑不會從舊日期開始連續追補；cycle 使用原工作表中獨立的 pilot ID，保留原 active cycle。狀態增加固定 protocol 與 pilotDate，供前景續跑辨識，而非以 HTTP 200 猜成功。 |
| `lib/premium-data-update.ts` | 同一工作表中使用 per-date pilot job ID，沿用原 lease / checkpoint / 發布邏輯；不覆寫 10/14 法人 checkpoint。普通與 pilot state 分開讀取。若普通工作曾 resource_exceeded，pilot 必須拒絕，不能透過更換 job ID 繞過 1102 circuit。 |
| `lib/native-owner-persistence-client.ts`（新增） | 擁有者前景協調器：先 GET 驗證資格，再用既有 owner / CSRF 路由送 check / continue / force；單次請求 15 秒，最多 400 個 POST、8 分鐘，等待至少 600 ms，上限 5 秒；非 JSON、錯誤、429、取消均停止，不無限重試。pagehide 取消，重新開站可接續 D1 既有工作。 |
| `lib/native-market-refresh-client.ts` | 接上原有首頁 / 強制更新呼叫點；只有伺服器明確宣告啟用才嘗試 owner preflight，關閉時仍只走原唯讀狀態。完成後再讀取已發布版本，只有 verified revision 改變才發出刷新事件。沒有修改熱力圖或 K 線組件。 |
| `lib/market-reader-source.ts` | 狀態僅新增不含憑證的 persistence capability；它不授權寫入，仍須通過 owner / CSRF / proof / lease。Source HMAC 契約、Locked client、會員與額度不變。 |

新前景協調器已接至現有 `stock-home` / `market-hub` 的原呼叫鏈；未改它們的顯示或操作。部署後仍預設關閉，沒有藉前端 JavaScript 保存服務 Secret 或取得 Writer key。

## 4. 試跑、資源與相容性驗收

### 隔離驗收 PASS，非正式 Runtime

- 官方留存 2026-10-21 樣本，從擁有者入口完成指定單日：價格 1,245 筆、T86 正規化普通股 1,079 筆，兩個獨立完整發布版本及 Reader 讀回。保留 partial 市場涵蓋標記。
- 隔離環境故意放入舊日期索引與 10/14 materialize checkpoint，證明只請求指定單日，舊 checkpoint payload 完全不變。
- 另驗證 backend 入口不能越過 pilot 日期或改查 TPEx；舊 1102 circuit 不可藉 pilot namespace 繞過。
- Source / unchanged Locked v32 HMAC client 相容測試繼續通過，取得相同價格 / 法人 publication，Reader 無 D1 mutation；匿名拒絕與會員隔離測試仍通過。
- 前景觸發驗證 disabled / non-owner / proof-required 不發 POST，合併並發、續跑、force、400-step / 8 分鐘上限、取消、HTTP / non-JSON / protocol 錯誤停止。
- 相關既有與新增測試 **119 / 119 PASS**，含 3 項 Production artifact 檢查。Production Build PASS。
- TypeScript 基準 144、候選 144，正規化既有行號與 D1 type 提示後新增 0、移除 0；不宣稱整個 repo TypeScript 全綠。

### 正式資源限制：NOT_TESTED

保持每批 25 rows、90 秒資料集 lease、20 秒 coordinator lease、12 秒 capability wall budget、48 個 scoped SQL statement 上限、單一 query 回傳 128 rows 上限。隔離觀測最大 46 SQL（含 host 計數）、單一 query 52 rows。日曆慢查詢仍會先 checkpoint，不將完整行情與日曆的 deadline 疊在同一請求。

Sites 官方 skill 說明每 isolate 128 MB，但沒有此正式 deployment 的 CPU / memory 實測或 1102 驗收。隔離測試中的最大 wall time 包含合成慢日曆時間，不可當作正式 Worker 性能證據。

### 部署包與回退核對

- `.openai/hosting.json`、原 `DB`、Worker 入口、Vite capability resolution、build plugin、schema / migrations 均未修改。
- Production artifact 保持正確 Source ID / DB；`dist/.openai` 只有 hosting.json，沒有 SQL / Drizzle payload；generated Worker 無 Cron、queue、workflow、新 storage 或 D1 migration declaration。
- generated Wrangler 的 UUID 是本地 preview placeholder，不能當正式 D1 UUID。上述封裝檢查也不能代替平台 migration journal 對帳。
- 正式上線前仍須平台確認無 pending migration 被自動套用。Sites 部署可能先套 migration，不能只憑部署失敗推定資料庫未變。
- 停止時將 `SOURCE_UPDATER_ENABLED=0`，**部署保存版本以套用新 Revision**，再確認 owner update 路由拒絕；只修改設定值不等於 Runtime 已停用。凍結所有 Writer，核對沒有 in-flight lease（資料集 lease 最多 90 秒）。
- 程式回退可使用原 v61 保存版本，D1 新增可信日資料與舊 checkpoints 不盲目刪除。若需資料層回復，必須使用平台已驗證備份，不自行清空、覆寫或還原原 DB。

## 5. 原生持續更新的真實狀態

**未正式啟用。** 程式現在有實際的 owner foreground trigger + durable checkpoint continuation，並且共用既有 Sites 原生取得 / Writer / Reader；不是只刷新舊快取。

它仍是前景模式，必須維持有授權的 Source 分頁。關站、手機程序被暫停或達到有界上限後，不承諾繼續執行；再次開站時可接續同一 checkpoint。沒有新增或啟用 Cron、Automation、Queue 或外部更新系統。關閉網站後每日自動持續更新仍 **NOT_ENABLED**，不能將這項前景能力稱為已恢復無人值守排程。

## 6. 正式啟用判斷與最少剩餘操作

| 條件 | 判斷 |
| --- | --- |
| 原正式 D1 完整備份 | BLOCKED：平台操作未提供 |
| 隔離還原與完整對帳 | BLOCKED：不能以 SQLite / 獨立測試 D1 代替 |
| Writer / Reader 權限及 rollback 程式 | 隔離 PASS；正式不變 |
| Production package 安全 | 本地 PASS；正式 migration journal 仍需平台確認 |
| 單日價格 + T86 試跑 | 隔離 PASS；正式 NOT_TESTED / 無寫入 |
| 正式資源 / 1102 | NOT_TESTED |
| 正式持續更新 | NOT_ENABLED |

**PR #62 尚未達本輪正式啟用 / 寫入門檻，維持 Draft。** 程式與本地部署包準備已完成，本輪沒有因沒有 backup 就停止修復其他工程，也沒有為了繞過 backup 改架構。

只剩使用者的一次外部操作：將已準備請求交給 OpenAI Sites 支援，取得原 Source / DB 的受支援備份及隔離還原能力與可核對證據。後續操作仍由本代理在已批准範圍處理，不需要使用者執行 Windows、建立新金鑰或逐項診斷。

取得實證及平台 migration / limits 確認後：沿用現有 owner identity，配置由真正結果建立的 recovery receipt，設定一個已公布的 `SOURCE_UPDATER_PILOT_DATE`，受控開啟 `SOURCE_UPDATER_ENABLED=1` 並部署套用 Revision；Source 首頁將在 owner 驗證後自動接續單日價格及 T86 工作。backend task secret 可維持不配置；不需要新 API Key。以正式發布版本、hash、日期、count、Worker 日誌及兩站 Reader 核對試跑；失敗立即停用並套用 Runtime，Cron 保持關閉。

## 7. 兩站維持原部署

| 站點 | 版本 / Deployment ID | URL |
| --- | --- | --- |
| Unlocked / Source | v61 / Revision 23 / `appgdep_6ade8f4b6c9c81919a1f7ce6df3bee25` | https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/ |
| Locked | v32 / `appgdep_6adce9771f9c8191a5f647ea0152c505` | https://stock-lens-deployment-probe.jacky-peggy-6679.chatgpt.site/ |

本輪沒有宣稱正式報價、歷史日 K 或 T86 更新至任何新日期。正式 D1 寫入 0 次，正式 Provider / Secret / 會員 / HMAC / 額度 / Cron 修改 0 次。
