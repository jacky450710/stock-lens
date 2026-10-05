# 歷史資料與 TPEx 正式來源設定

本文件是部署後的設定／驗收說明。本次沒有 Deploy、修改 Site、綁定 secrets 或啟用排程。

## 背景回補

`worker/index.ts` 在 `/api/market-flow`、`/api/market-status`、`/api/market-history-status` GET 用 `ctx.waitUntil(runHistoricalBackfill())` 啟動背景工作；HTTP 回應不等回補。既有前端每 60 秒讀 D1 metadata，持久化 `nextRunAt` 和 D1 job lease 可抑制多人同時啟動。原生 scheduled handler 同樣可續跑，包括收盤前。

每次最多兩批、每批兩個缺少的日期，開始下一批前檢查 15 秒工作預算；單一官方查詢有 timeout。不是一次抓完 30 日，也不是每次讀取都重抓。成功日期保留不重寫；未確認的失敗日期單獨記錄 5 分鐘重試時間，官方確定休市的證據單獨保存。中斷或下一個 isolate 可從 D1 繼續。

候選範圍為最近 90 個日曆日的台灣平日，逐市場驗證官方行情日與法人日。只有同日完整官方資料才寫 daily session。沒有成功取得最新 TPEx 時，不為 TWSE 的每個歷史日期重試 TPEx。TWSE 可獨立到達 30 日；TPEx 來源恢復後才回補其歷史。完成後 30 分鐘狀態檢查不再抓已成功行情／法人日期。新交易日另由收盤更新或手動例外 refresh 建立。

區間啟用需要該市場在目前資料日實際有 1／5／10／20／30 日的有效 calendar。星圖 Y 比較所選 N 日與前 min(N,10) 日，故今日／5／10／20 日加速度需要 2／10／20／30 日；30 日法人與排行可用，但 30 日加速度需要 40 日，本輪 UI 維持今日／5／10／20。不同市場日期或不足區間不混入；只有成功市場會呈現，並標明範圍。

沒有任何訪客且沒有原生 scheduled event 時，不會自行執行背景工作。無人每日更新仍需平台提供 `POST_CLOSE_SCHEDULE.md` 的同一 Worker cron；本輪未啟用任何排程。

## 唯讀診斷

部署後讀 `/api/market-history-status`：

- `counts`：可供連續有效交易區間使用的各市場 calendar 日數（上限 30）。
- `storedValidDays`：D1 真實成功 daily session 各市場筆數；可能多於 30，並不等於前端 replay 長度。
- `tradingDates`：實際官方有效日期。
- `status`、`nextRunAt`、`error`：回補進度與暫停原因。
- `sourceConfiguration`：是否有 binding／credential；僅名稱與 endpoint，不回傳密鑰值。

## TPEx proxy 的已知設定契約

直接來源是官方 `/www/zh-tw/afterTrading/dailyQuotes` 和 `/www/zh-tw/insti/dailyTrade` 指定日期報告；最近日期另可用官方 OpenAPI。request 有 Accept、Accept-Language、Mozilla User-Agent、TPEx Referer；server fetch 不依賴瀏覽器 CORS。

只有直接 TPEx 失敗且要用現有架構的官方 relay 時，Worker 需要：

| 名稱 | 類型與來源 | 用途 |
| --- | --- | --- |
| `DB` | 此新版 Site 的 D1 binding | 快照、calendar、續跑進度、原子鎖 |
| `MARKET_SOURCE_PROXY_URL` | 此 workspace 獲授權的 Supabase `stock-source` Edge Function URL | 從可存取 TPEx 的伺服器取得原始官方報告 |
| `MARKET_SOURCE_PROXY_ANON_KEY` | 同一 Supabase 專案的 legacy anon JWT credential | 呼叫有 JWT 驗證的 gateway；不是 service_role key |

HTTP headers 是 `Authorization: Bearer <anon JWT>`、`apikey: <相同 anon key>`、`Accept: application/json`。

目前程式的舊預設 endpoint 是 `https://bgbafoduqrbraehzzixf.supabase.co/functions/v1/stock-source`。**這只表示 source 的 fallback URL，不表示新版 Site 已取得該服務授權、已設定 credential 或遠端 function 版本正確。** 不得自行共用舊站 secrets、猜值或修改舊站。若使用 relay，需 workspace 管理者確認可用服務與 credential，並確認遠端 function 支援 `kind=tpex-prices&date=YYYY-MM-DD`、`kind=tpex-institutional&date=YYYY-MM-DD`；專案 `supabase/functions/stock-source/index.ts` 已有此 dated handler，本輪沒有部署它。

本輪 Codex 的網路政策直接拒絕 TPEx 與上述 Supabase host；這不等於正式 Cloudflare Worker TLS／網路也被拒絕。正式 Site 完整 URL／D1 或 bindings 無法在本輪讀取，因此無法確診正式站究竟缺 credential、relay 版本或直接來源 transport。TWSE 30 日已實證；TPEx 6488 的 live 30 日及 production bindings 仍是驗收 blocker。
