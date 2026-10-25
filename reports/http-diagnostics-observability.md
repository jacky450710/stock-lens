# HTTP 診斷可觀測性修復

基準為正式 Source v60 commit b68ff0aa7e653f1025d4dabaa7b1f8020505bdff；本分支只修改診斷與其專屬路由，不帶入其他候選。Locked 不變。

## 行為
- 精確 GET `/internal/official-http-diagnostics/readiness` 回傳 JSON，protocol `source-http-diagnostics-v2`、version、enabled、ready、expiresAt（僅通過授權）、errorCode 及 requestId。HTML 及 HTTP 200 本身不等於 ready。
- 頁面 PAGE_LOADED、readiness READY、POST_RECEIVED、AUTHORIZED、UPSTREAM_STARTED、UPSTREAM_COMPLETED／UPSTREAM_FAILED 共享 requestId。批次內四個 target 另以 target 區分；requestId 是關聯值，不是授權或防重放憑證。
- 無效用戶、停用、錯誤方法／路由、CSRF、無效／過大／逾時 body、未知 target、MIS 未獲准、期限及限流，均產生 REJECTED 審計。非法 requestId 不原樣回顯，改由伺服器產生 UUID。
- 前端不跟隨跳轉；保留 HTTP status、Content-Type、errorCode、requestId。非 JSON、JSON 語法錯誤、協定不合、登入 HTML 與網路失敗分開顯示，不回傳原始回應本文。
- Bootstrap 不再記錄完整站內 user ID，僅記錄 ownerVerified 與相關 requestId。
- 原 owner、同源與 Sec-Fetch-Site、Secret／Reader 隔離、短期限、5 秒截止、body byte limits、isolate 限流均保留。不改市場 Provider，不讀寫 D1。
- 診斷路由先進入自己的安全守衛；其他產品與 Writer 路由保持原守衛。配置逐鍵選擇有效字串 binding，否則沿用 env，避免不明值覆寫。

## 日誌查詢
原生 `sites_get_site_worker_logs` 只支援 project_id、since_minutes、limit、errors_only；**沒有伺服器端 requestId／路由 filter 或分頁**。

未來獲准驗收時可用 `since_minutes:1,limit:100,errors_only:false`，只解析 `source_http_diagnostic_stage`、`source_http_diagnostic_rejected`、`source_http_diagnostic` 的自有欄位，依 requestId 與 target 在回傳結果內精準篩選。不得輸出平台 request headers。這是客戶端篩選，不能突破 100 筆上限。

若回傳達 100 筆或缺少必要階段，記錄 `LOG_UNAVAILABLE_OR_INCOMPLETE`，不能推定沒有請求。日誌屬平台保留期內的觀測資料，**不保證完整、永久或跨 isolate 恰一次**。本輪不增加永久審計資料表。

## 驗證及發布限制
20 項合成測試涵蓋原安全界線、readiness 協定、所有主要拒絕、成功／失敗階段串接、HTML／錯誤 JSON／錯誤協定及前端顯示。這些不是正式 HTTP 驗收，也不證明 Safari/CSP 實際顯示。

本輪只允許發布預設關閉版本：SOURCE_HTTP_DIAGNOSTICS_ENABLED=0，無 diagnostic/bootstrap deadline。不更動 Secrets、設定、會員、HMAC、額度、D1 或 Locked；不要求使用者操作，不啟用、不呼叫 TWSE／TPEx／MIS。
