# 第三輪：TWSE 日行情／T86 有界持續更新候選

基準：Draft PR #62 / `73e46b34f5829b8a96e954ce92dec95300d6748c`。正式 Source 仍 v61 / Revision 23，Locked 仍 v32。未發布、未寫入正式 D1、未改設定或 Secret、未啟用 Automation / Cron。本輪沒有重新探索已知 BLOCKED 的備份工具。

## 三項工程成果

### 1. 有界增量追補與 checkpoint 續跑

`lib/source-update-cycle.ts` 延用原 Writer / Reader，改進協調控制：

- 每資料集每視窗最多處理 **3 個交易日、10 個日曆日**；每個 HTTP 請求仍只做一個既有 Writer step，每批 25 rows。
- 移除舊的「從目前往前 14 日截斷」規則。保留較舊未完成 cursor / work，不能因較新的 pilot publication 而跳過舊缺口。
- 已驗證 publication head 是發布依據；舊 dated index 僅作重驗候選，不直接視為驗證成功。原 Writer 重驗及建立 head 後才記錄新發布。
- 普通 job、pilot job 與 pilot cycle 的既有隔離保留。不更動原工作 ID、lease 或 Source / Locked HMAC 合約。
- 視窗額度用完回傳 `bounded`、保存下一日期；新的 check / force 通過冷卻後才開下一視窗，continue 不能無限重置額度。
- 價格與 T86 各自追補、等待與發布。T86 等待昨日公布時，價格仍可推進到新日；不讓其中一個資料集凍結另一個的 target。
- 官方交易日曆由既有 engine 核對；確認休市只記 closure，不建立行情、不增加有效發布日。候選日期不等於官方已發布日期。
- pending / timeout / temporary source failure 保存 cursor、分類與 nextRetryAt；官方尚未公布延後 1 分、2 分，反覆未公布進入長退避。不在同一前景視窗睡眠重試，不把無資料當休市。
- 資源超限、checkpoint 損壞、安全授權或驗證拒絕會停止；不能透過換 pilot ID 繞過既有 1102 circuit。

本輪找出並修正兩個直接妨礙真實續跑的缺陷：

1. `lib/source-reader-runtime.ts` 原本未轉交 `SOURCE_UPDATER_ENABLED`，造成正式 build 的公開狀態永遠不宣告前景續跑能力。現在只轉交這個非憑證旗標；Secret、recovery proof、owner ID 仍不在 Reader 白名單。
2. `lib/source-update-context.ts` 原本只准 closure 的主 key，卻不准原 snapshot helper 必須寫入的 chunks，導致正式休市日在 capability gate 被拒絕。現在只增加本次 TWSE / 本日期 closure chunk prefix；其他日期、市場及 Reader mutation 仍拒絕。

`lib/premium-data-update.ts` 增加 checkpoint 結構驗證，並在舊 T86 materialize 工作續跑時沿用原驗證 / publication activation，補上過去缺少的 descriptor；沒有另寫一套持久化引擎。損壞 spool identity、cursor、stage、筆數或 pending checksum 結構在上游請求前停止。

### 2. 分資料集日期與安全狀態監測

新增 `lib/source-update-health.ts`、`lib/source-update-monitor.ts`，沿用現有 `/api/data-status` 與 owner-only `/api/source-update`，沒有新增公開管理入口。

| 對象 | 取得內容 | 不提供內容 |
| --- | --- | --- |
| 一般市場 Reader / 兩站共用資料狀態 | 最新線上價格日、最新線上法人日、已驗證持久化價格日、持久化 T86 日、各自最後發布時間與可用性、真正自動更新旗標 | 工作 ID、checkpoint 明細、安全錯誤分類、SQL、Secret、完整 Worker log |
| 已驗證 Site Owner | 原 cycle 進度、日期、已處理 / 總筆數、重試時間、等待官方與安全停止分類、recovery gate 狀態 | lease token、input spool、pending rows、完整錯誤訊息或憑證 |

Writer 關閉及 recovery proof 缺少時，Owner GET 仍可 **SELECT-only** 監測；POST 仍拒絕且零 DB mutation。服務通行憑證或 Reader HMAC 不會取得 owner 權限。協調器 JSON 損壞也能回傳安全的 `CHECKPOINT_INVALID`，不回顯原 payload。

`lib/native-owner-persistence-client.ts` 保留 400 次 POST / 8 分鐘界線。現在把 `waiting`、`bounded` 當成本視窗終點；監測 GET 成功不代表獲准寫入，Writer 關閉或 proof 未通過時不送 POST。關站不承諾繼續，重新進入可從 durable checkpoint 接續。

市場日存檔不代表已物化完整股票歷史 K；仍保留原 `stockHistory:null` / 實際資料日期，不把單日報價、法人日或已回補市場日冒充所有圖表與指標已更新。

### 3. 原生背景觸發能力核對

本輪只讀一次現有 Source metadata，證據見 `native-persistence-round3-trigger-evidence.json`：

- 仍有一個已掛載的 Asia/Taipei 16:00 / 17:00 / 19:00 Automation，**停用中**。沒有建立重複任務或恢復排程。
- Sites 官方 `references/recurring-updates.md` 說明雲端 task / Site MCP 更新，但要求可在使用者不在場時取得的受支持 Writer 授權，並實測更新與持久化讀回；只有 schedule 存在並不代表 Writer 可執行。
- 目前站點沒有宣告 hosted Site MCP 更新工具。Worker scheduled handler 維持 no-op。私有 service transport 不提供 Site owner 身分，也不能代替獨立 Writer HMAC；現有部署尚無可驗證的 unattended Writer 呼叫與多次續跑契約。
- 本輪可用 Sites 工具只有建立 schedule 的操作，沒有可用來驗證此既有 task 實際呼叫 Writer 的介面。不得建立新任務來猜測可行性，也不能新增憑證或放寬 owner / HMAC。

因此候選明確輸出 **`BACKGROUND_NOT_SUPPORTED`**、`UNATTENDED_WRITER_ACCESS_NOT_VERIFIED`、`continuousAutoUpdateEnabled=false`。這個狀態限定於**目前站點已核對的授權與續跑路徑**，不是宣稱整個 Sites 平台沒有排程產品。保留有界前景方案，沒有把瀏覽器計時、hidden tab 或 waitUntil 當無人值守更新。

## 真實資料隔離回放與故障驗收

結果與官方原始樣本 SHA-256 見 `native-persistence-round3-verification.json`。未重新向官方行情 API 取數。

| 驗收 | 證據及結果 |
| --- | --- |
| 連續三個交易日 | 留存 MI_INDEX 與 T86：2026-10-20、10-21、10-22；完整 bounded owner 路徑，分段續跑；最終價格 1,242 筆、T86 普通股 1,072 筆，維持 partial |
| 中途休市 | 留存 T86 10/8 → 10/12 → 10/13，官方曆 10/9 補假；沒有對 10/9 取 T86 或製造發布；3 日額度滿即 bounded，下一日期 10/14 保留 |
| TWSE 成功、T86 等待 | 合成故障控制，價格發布不被 T86 阻擋，nextRetryAt 前無重取；另驗證跨日價格可獨立前進 |
| 同日重觸與並行 | durable cycle / dataset lease 合併，多個擁有者觸發不重複發布；同日冪等保留既有測試 |
| Writer 關閉 | POST 零 mutation；Owner GET SELECT-only；真實 Worker scheduled handler 在旗標 0 / 1 下皆不呼叫 DB 或上游 |
| 中斷與損壞 | checkpoint 續跑、chunk 失敗、已提交後回應遺失仍保留第一輪覆蓋；新增損壞 job / coordinator JSON 拒絕及 Owner 監測 |
| 1102 / 日期錯誤 / 長期無資料 | 保留 resource circuit 與日期一致性測試；長退避不生成新日期、不清空舊 publication |
| Source / Locked 一致 | 未修改的 v32 HMAC 客戶端讀回最終 10/22 同一 quote / T86 revision，Reader 零寫入 |
| 會員 / HMAC / 額度 | exact Locked v32 Commit `2533646d0405679c83b349ed109b6289c01b2be8` 的 11 項既有測試通過，含 PGlite Gateway、登入 / Session、5 次原子額度、同日去重、錯誤來源不扣次、HMAC / nonce / client 限制 |
| 正式封裝 | 原 Source ID / DB、無 SQL payload、無新 migration declaration、無新 Cron / queue / workflow / storage binding |

Source 相關回歸 **141 / 141**、原 Locked v32 **11 / 11**、Production artifact **3 / 3**，合計 **155 項不同案例通過**。Production Build PASS。TypeScript 既有基準與候選均 144 條，新增 0，不宣稱全專案 typecheck 全綠。

部分舊測試在本輪修正測試契約：使用與正式 Vite 一致的 raw binding 例外、提供 Workers 正常 bindings 引數、對 GET updater 接受既有 405、簽署既有 non-chargeable analysis contract、允許有界官方唯讀失敗探測、使用與工作 ID 相符的 spool fixture。沒有放寬正式行情完整性或授權；修正後實際 Worker 邊界測試仍驗證所有未授權寫入與敏感資料路徑拒絕。

隔離觀測最大 SQL statements 46、單一 query 回傳 52 rows。這不是正式 CPU / memory / 1102 驗收；相關值仍為 NOT_TESTED。PGlite、SQLite、fake Request 與合成故障均不構成正式 D1 備份或正式 Runtime 成功。

## 正式狀態及下一步

| 項目 | 結果 |
| --- | --- |
| 有界追補 / 續跑 / 狀態程式 | 完成候選及隔離驗收 |
| 可靠無人值守觸發 | 現有路徑 `BACKGROUND_NOT_SUPPORTED`，未啟用 |
| 正式 D1 寫入 / 設定 / Secret 變更 | 0 |
| 正式部署 / 啟用 Cron 或 Automation | 0 |
| 正式官方新資料、兩站新日期與 CPU / memory | 未驗收，不宣稱恢復每日更新 |

等待支援解除後仍需：

1. **既有正式安全條件**：原 Source D1 真正備份 / 隔離還原證據、可用 recovery receipt、正式 migration journal 與資源限額確認。本輪未重新研究工具，也未略過此 gate。
2. **受控啟用及實測**：先部署閉合狀態候選，套用已批准的單日 pilot 設定與 recovery receipt，受控寫入 TWSE 價格 / T86、核對 head / hash / dates 與實際兩站 Reader。再經批准移除 pilot 日期限制，執行有界日常追補；失敗關閉旗標並部署套用 Revision。會員與 HMAC 不變。
3. **若要關站後更新**：平台須提供可核對、最小權限的 unattended Writer 身分與雲端 task 多步續跑契約，包含有效的復原憑據生命週期。確認後才能接上既有 Automation，沿用本輪協調器及 Writer，不需重寫資料引擎；在未驗證前不恢復排程。

前景方案不需要新 API Key。切回原版本前必須先將 Writer 關閉並部署套用，待在途 lease 停止；保留新可信存檔與舊工作，不盲目刪除 D1 或 rollback 資料。

正式站維持：

- [Unlocked](https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/)：v61 / Revision 23，Deployment `appgdep_6ade8f4b6c9c81919a1f7ce6df3bee25`。
- [Locked](https://stock-lens-deployment-probe.jacky-peggy-6679.chatgpt.site/)：v32，Deployment `appgdep_6adce9771f9c8191a5f647ea0152c505`。

本輪完成後停止，不發布。
