# Sites 正式 Runtime HTTP 驗證能力

日期：2026-10-26（Asia/Taipei）。本輪僅診斷能力；沒有啟用行情來源、變更 Secret、寫入 D1、更新會員／額度／HMAC 或啟用排程。

## 結論及具體原因

可以在**原 Source Worker**加入受保護、短時間啟用的診斷入口，不需新服務。已實作候選；**尚未發布／啟用，也沒有正式行情測試結果**。

目前不能把「已具備 Sites 管理工具」當成「能呼叫任意 Sites API」：

1. 原生 Sites 工具能管理版本、設定、資料庫唯讀及 Worker 日誌，沒有通用 HTTP invocation 工具。
2. 前輪 `get_site(include_mcp_connection=true)` 的實際回應為 `INVALID_ARGUMENT`：`The published Site does not declare an MCP server. Enable MCP and republish it.` 現有 manifest 也沒有 MCP capability；本輪不為此增加一套 MCP 服務。
3. 執行器曾在私人 Sites CONNECT 階段遭 403，屬到站前代理限制，不是 Source API 或官方上游 HTTP 403。本輪不重試該已知失敗。
4. 正式 Worker 僅明確放行產品 Reader、首頁及受控更新入口，沒有任意 fetch／MIS／CSV probe。舊 `/internal/data-update` 被拒絕；既有 `readonlyMarketInspection` 也不接受任意 URL 或 MIS。
5. 不能直接重新打開舊 Writer diagnostics／ETF MCP：它們存在租約、checkpoint、快照或 ETF 資料寫入，與本輪零 D1 寫入不相容。

## 可重用的授權

沿用 `nativeBrowserUpdate()` 已有的方式：**Sites dispatch 注入的站點內 `oai-authenticated-user-id` 必須等於 `SOURCE_UPDATER_OWNER_USER_ID`**。不是會員 Email、一般 member Session，也不是跨站 account user ID。

依 Sites 官方技能 `references/identity-and-secrets.md`，平台身分 ID 在不同 Site 不同；整站 service bearer 不提供使用者身分。診斷因此要求真實 browser identity，並拒絕整站 bearer、Authorization 及 Reader signature。不讓 Locked 的 Reader HMAC 取得診斷權。

本輪只讀 Source 設定 metadata，Revision **16**；**未配置 `SOURCE_UPDATER_OWNER_USER_ID`**。新診斷開關與期限也未配置。未讀取 Secret 明文，未更動設定。這是不能立即安全啟用候選的具體前置缺口，不應拿未知的登入 ID、管理員 UUID 或帳戶 ID 猜填。

## 最少檔案及已完成實作

1. `lib/source-http-diagnostics.ts`：全新、無 import 的伺服器診斷模組；不依賴 DB、會員、Writer、Provider、快取或背景任務。
2. `worker/index.ts`：Source 身分／模式守衛之後，增加 `/internal/official-http-diagnostics` 精確路由。其他路由、Writer／Cron、bindings、manifest、HMAC 均不變。
3. `tests/source-http-diagnostics.test.mjs`：安全與資源界線回歸測試。
4. 本報告。

Locked 不增加診斷路由或外部 fetch；這是 Source 管理功能，不是行情協定變更，因此不需修改／重新部署 Locked。

## 固定目標

只接受 `{ "target": "固定識別" }`，不接受 URL、hostname、股票代號、日期、headers、代理或任意 query。

| target | 唯一允許的官方請求 |
| --- | --- |
| `tpex-csv-11370` | `https://www.tpex.org.tw/web/stock/aftertrading/DAILY_CLOSE_quotes/stk_quote_result.php?l=zh-tw&o=data` |
| `tpex-csv-11371` | `https://www.tpex.org.tw/web/stock/aftertrading/otc_quotes_no1430/stk_wn1430_result.php?l=zh-tw&o=data&se=EW` |
| `mis-fixed-sample` | `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=tse_2330.tw%7Cotc_6173.tw%7Cotc_6274.tw%7Cotc_3105.tw&json=1&delay=0` |
| `twse-price` | 既有 TWSE `MI_INDEX?type=ALLBUT0999&response=json` |
| `tpex-price` | 既有 TPEx `/openapi/v1/tpex_mainboard_quotes` |
| `twse-institutional` | 既有 TWSE `T86?selectType=ALLBUT0999&response=json` |
| `tpex-institutional` | 既有 TPEx `/openapi/v1/tpex_3insti_daily_trading` |

診斷不表示已取得 MIS 展示授權；若官方不允許此類自動測試，維持該目標不執行。不能以新增診斷能力繞過上游限制。

## 安全及資源限制

- 預設關閉。只有 `SOURCE_HTTP_DIAGNOSTICS_ENABLED=1` 且 `SOURCE_HTTP_DIAGNOSTICS_UNTIL` 是**最多未來 10 分鐘內**的有效絕對時間才允許；每次請求重新判定，過期即拒絕。遠期時間不能讓它長期開放。
- 沿用 owner-private Source 存取政策與 Source 身分／unlocked 模式守衛；上線前必須原生 `get_site` 再確認唯一擁有者及沒有其他 viewers／groups，不靠舊 flag 推定分享政策。
- 管理員 GET 只回傳手動操作頁，不取上游資料；不自動重試、不預抓、不自動輪詢。頁面 CSP nonce、禁止 iframe／外部 script，以 textContent 顯示結果。
- POST 強制同源 Origin、`Sec-Fetch-Site=same-origin`、精確自訂 header／JSON Content-Type；body 上限 96 bytes、讀取限時 1 秒，拒絕額外欄位。
- 每次僅一個官方 GET，`redirect:manual`，不跟隨同主機或跨主機跳轉，不建立 Cookie session、不模仿認證、不轉送使用者或後端憑證。
- 連線與 body 共用 **5 秒**截止；MIS 128 KiB、CSV 1.5 MB、既有官方 JSON 2 MB 上限；Content-Length 與實際串流均檢查。超限／逾時資料不標完整、不做部分 payload checksum。
- 每 isolate 最多一個執行中請求；每個目標 10 分鐘內最多一次，包括失敗。目標固定，Map 最多 7 個 key。
- **isolate 限流不是跨 isolate 全域限流**。沒有新增 D1 寫入、Durable Object、WAF 或 rate-limit binding；若要求嚴格全域最多一次，現有零寫入工具契約尚不能保證，須先確認平台原生限流能力，不能假稱已做到。
- CSV 只證明收到完整 bytes／類型／hash，**不以換行數冒充有效股票數**。JSON 只回傳觀察到的資料日期、陣列筆數與有限 schema 摘要；最多掃描 3000 列，明示是否掃完。MIS 僅固定四檔的白名單欄位，HTTP 200 不等於 Provider 驗證成功。
- Redirect 只回傳同源／官方主機 boolean、已知 `/errors` 路徑及 Location hash，不輸出 query 值；上游錯誤內文不回傳。輸入例外只映射穩定 ASCII errorCode。

## 審計及可執行的部署後驗證流程

候選 console 審計 event 為 `source_http_diagnostic`，帶 requestId、Sites-Source-Worker runtime、固定 target、時間、HTTP status、Content-Type、bytes、完整 body hash、duration、失敗碼及 `persisted:false`。拒絕身分也有安全拒絕 event；不記錄 Cookie／Secret／HMAC／原始上游內文。審計保存位置為平台 Worker logs，**不是 D1 永久審計表**；可查詢時間窗及保存期限仍依平台，沒有另作永久保存保證。

1. 核對即將發布的 Source 實際 saved version、commit、owner-private audience、原 bindings／環境設定與無 migration／triggers。候選分支包含既有未部署修復時，**不能直接整包當成純診斷升級**；只將本輪兩個執行檔的變更移植至最新已發布 Source commit，或先完成其他差異的各自驗收。
2. 核對擁有者的**站點內**身分。現有設定沒有該 ID，須由可信 Sites 登入 session 取得／核對，不能用 GitHub、Supabase 或 workspace account ID 替代。若平台沒有可取得此身分的介面，先補受限的「僅回傳本人身分」bootstrap 設計；**本候選未加入 bootstrap，也不猜填 ID**。
3. 在安全條件成立後保存並部署診斷候選，先保持新開關關閉；確認原產品 Reader 不變、診斷拒絕。再設定已核對的 owner ID、開關及短期限，透過受支援版本流程套用新 Revision。這些是尚未執行的操作，不是本輪成果。
4. **現有工具可執行的替代驗收**：擁有者以原私人 Sites 頂層登入，開啟 `https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/internal/official-http-diagnostics`，選目標、按一次「執行一次」。這個頁面在 Source runtime 發出官方 HTTP；不要求 Windows、Token 明文、Cookie 或瀏覽器 Console 指令。
5. Codex 使用原生 `sites_get_site_worker_logs`，以短時間窗及 requestId 對照正式部署。只抽取本模組的安全 event；不輸出平台請求 headers。頁面回應與 Worker event 相符，才可標示 **Sites 實測**。現有 Sites 工具仍不能替擁有者按按鈕；沒有觸發就維持 NOT_TESTED。
6. 如未來平台提供受支援的診斷 invocation／已連接 MCP，可另行評估；**僅宣告 MCP 不會自動產生可用工具，也不修復執行器 CONNECT 路徑**。本輪不重新宣告 MCP、不安裝新插件。

## 關閉與回復

- 任一權限異常、超限、非預期寫入或部署失敗立即停止，不反覆重試。診斷模組沒有 D1 入口，也不會發布行情。
- 正常完成後將新開關設 0、清除／過期新期限，按既有流程發布使設定 Revision 套用；保留其他設定不動。10 分鐘期限提供自動拒絕保護，但不等於已部署開關關閉。
- 核對部署成功及 Runtime 對診斷回覆 `HTTP_DIAGNOSTICS_DISABLED`，且 `sourceCalled:false`。僅查看設定列表不算 Runtime 驗收。
- 最終移除兩個執行檔改動，或回復至已記錄的切換前版本，再確認原 Reader 可用。程式回退不當作 D1 還原；本方案沒有資料變更可還原。

## 本輪驗證與未完成狀態

- 安全候選測試 **12／12 通過**；測試為合成回應，**不是官方行情測試**。涵蓋預設關閉、過期、缺 owner、匿名／錯誤身分／service token／Reader HMAC、CSRF、任意 URL、超大 body、固定 MIS 樣本、302、不洩漏上游訊息、Content-Length／串流超限、同 isolate 限流／併發、response headers／body 各自卡住時的 5 秒截止，以及無 DB 依賴。
- Source Production Build **通過**。TypeScript 與既有 OTC 候選基準均為 140 個既有 diagnostics，按檔案／錯誤碼／訊息忽略行號後比對：**新增 0**，不宣稱全專案 Typecheck 全綠。`git diff --check` 通過。
- `SOURCE_UPDATER_OWNER_USER_ID` 未配置、沒有原生 invocation、缺少 owner session 觸發：正式 HTTP 仍 **NOT_TESTED**。
- 不修改 Locked；其登入／HMAC／額度及圖表程式完全不變。
- Source／Locked 保持既有 v58／v32，無新 Deployment ID。原網址不變：
  - Source：https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/
  - Locked：https://stock-lens-deployment-probe.jacky-peggy-6679.chatgpt.site/
- 本輪完成的是可審查的驗證能力候選與操作方案，**不是正式 Runtime 診斷已可操作或官方來源已恢復**。
