# Stock Lens：個股技術資料鏈與快照刷新修正

基準：`9af4ca17f8cbf8006e5c0a270fd2bc0d261afe2e`。匯出 ZIP 的 `VERSION_MANIFEST.json` 記錄本次完整 commit。建置／匯入根目錄：`sites-source/`。

## Root cause 與資料流

- 前端要求 adjusted 時直接選 `history.adjusted`。來源失敗為 null，整個 chart view 回傳 null；bars 與 analysis 同時消失，KD、MACD、MA、成交量、支撐／壓力與總覽一起變空。問題不在各指標公式。
- 還原來源主要依賴 FinMind TaiwanStockPriceAdj。舊紀錄已有免費權限不足 HTTP 400；本環境禁止連線 FinMind，不能斷言目前正式站也是同一 HTTP 狀態。原本 extended raw 稍晚於官方最新日，便無法利用事件參考價，即使本地已有官方 native bars。
- 來源失敗快取一小時；調整 revision 只包含 factors，無法識別同日原始 OHLC 修訂。一般 Yahoo quote 已套用股票分割，但 raw API 未先依明確分割事件還原原價。少於 60 根的有效 raw K 被整包拒絕。
- 舊 Trial 採 parent 提供個股結果、共用 Core 讀 history 的架構。parent 結果不一定寫入 Core 的 D1，history 曾要求先有 stock snapshot，因此 cold D1 也可能造成還原資料失敗。
- 強制市場刷新把新檢查時間當成資料變更，反覆寫入 session、quotes、indices、排名衍生資料。Worker 共用 Promise<Response> 並跨請求 clone，實際本地 Cloudflare runtime 出現跨請求串流 I/O 錯誤。
- Bubble 初始載入等 summary 才讀星圖快照；單獨先抵達的快照亦被 starView 選擇條件遮掉。修正並行載入後另外修正了 null periodView 防護，沒有改資金公式。

現在資料流為：symbol → FinMind native / Yahoo explicit split reversal → canonical raw + 官方最後有效 OHLC → D1 → history → 驗證 adjusted 或保留 raw → 同一 effective series → 日／週／月聚合 → MA/KD/MACD/volume/support/resistance/summary → chart/tooltip。

## 定義、來源、cache

歷史價格以最新有效交易日為基準。事件前的 OHLC 同乘「事件後官方參考價 / 事件前收盤價」，多事件連乘；事件當日與最新交易日不套歷史係數。成交量保留來源原值。使用官方事件參考價，不從價格跳空猜事件。

支持除權、除息、減資、分割、反分割與面額變更；原有 factor／事件去重／衝突驗證保留。

Raw priority：FinMind TaiwanStockPrice → Yahoo daily（明確 split reversal，既有 proxy 仍可備援）→ 原有官方最新日校準。非空、symbol、OHLCV 驗證後才能成功；短 history 可算的指標繼續計算，所需根數不足明示，不偽造 MA60。

Adjusted priority：FinMind TaiwanStockPriceAdj → TWSE 全部事件族群參考價（限上市）→ 原有 FinMind 四種事件資料完整驗證 → Yahoo adjusted close 與 explicit splits。TPEx 不錯用 TWSE 事件報表。

新增官方 TWSE 公開來源（無新增 credential）：

| 報表 | endpoint | 參考價欄位 |
| --- | --- | --- |
| 除權息 | /rwd/zh/exRight/TWT49U | 除權息前收盤價／除權息參考價 |
| 減資 | /rwd/zh/reducation/TWTAUU | 停止買賣前收盤價格／恢復買賣參考價 |
| ETF 分割 | /rwd/zh/split/TWTCAU | 停止買賣前收盤價格／恢復買賣參考價 |
| 面額變更 | /rwd/zh/change/TWTB8U | 停止買賣前收盤價格／恢復買賣參考價 |

官方 range、schema、實際事件日期與正值 factor 必須有效；任一必要報表失敗不得把不完整事件集合標成 validated。明確官方無資料狀態才接受空事件列表。各報表以 range 快取 5 分鐘，force bypass。

History v5 payload 的 raw/adjusted 分開存放；derivative identity 包含 symbol、timeframe、mode、source revision。revision hash 包含全部 raw OHLC/volume、adjusted OHLC/factors 與 actions。positive cache 5 分鐘，failure 15 秒；前端模式／週期切換也遵守相同 TTL，避免舊 historyData 無限留存；錯 symbol／資料日、未驗證 series、改動最新 OHLC、future cache timestamp 不能直接使用。

API 提供 source、requestedMode、priceMode、timeframe、dataDate、fallbackUsed、sourceFallbackUsed、sourceRevision、sourceDiagnostics、errorReason、cacheKeys。history API 保留完整日線，前端使用所選模式的日線聚合週／月線，沒有把週月指標套在同一份日線上。

Adjusted 不可用時，effectiveMode 為 raw；畫面明示「還原 K 暫時無法取得，目前技術指標使用一般 K」。source 的錯誤不能把 raw 冒充 adjusted。raw/adjusted 的 chart、tooltip、指標與 technical summary 都跟著 effectiveMode 重算。

MA5/10/20/60 使用足夠根數才有值；量比需要最新量加前 20 根均量（21 根），零均量回傳 null。支撐／壓力取最多 20 根實際 low/high。KD9 seed50、MACD EMA12−26 / DEA9 / histogram2 的既有公式保留；availability metadata 標示暖機長度。

History cold start 從官方／來源重新驗證並建立 server stock snapshot，共用初始化與 extended-history request；不相信 client-uploaded candles，不改 parent 的 Email／會員／試用權限路徑。

## 效能

只略過「交易日、coverage、全部行情／法人金融欄位都相同」的重複 session 與 derived writes。強制更新仍重新查官方，官方價格修訂必須寫入。partial／retained market 不走假成功捷徑。

inFlight 共用序列化結果，每個請求建立自己的 Response，避免跨請求串流。原 D1 lock/release/heartbeat 保留。前端 dedup 相同 request，D1 星圖／行情／summary 並行讀取；已有星圖先呈現，強制刷新保留舊圖至新 generation 驗證完成。

同一個本地 production Worker + 真實本地 D1、2,000 檔 deterministic response fixtures、每 upstream 固定 80ms 的測量；**不是正式站秒數**：

| 項目 | baseline | 修改後 |
| --- | ---: | ---: |
| cold refresh | 0.444s | 0.387s |
| warm refresh（三次平均） | 0.407s | 0.228s |
| 星圖 snapshot read（三次平均） | 0.120s | 0.078s |
| 每次 warm 新增 snapshot chunks | 245 | 3 |
| 並發 dedup | 跨請求 stream 500 | 通過，只有 4 個 official requests |

真實 MarketHub Chromium 390×844：summary 刻意延遲 1.5 秒時先呈現 Bubble；upstream refresh 被刻意阻塞時仍保留 Bubble。精確量測、請求清單與 before/after JSON 保存於 verification。

## 驗證

51/51 focused tests：本次 26 項 technical pipeline regression，加既有 25 項 adjusted-K/phase3 相關測試。沒有重跑無關的全套市場分析。Production build 成功。兩個 actual Chromium + built Worker + local D1 scripts 通過；不是只驗 API 200。

- 2330：既有 267 根 native + 真實 2025/09、2025/12、2026/03、2026/06 除息 reference captures。
- 2409：官方 2022/10/11 減資（14.70→15.87）與事件前後 raw。
- 0050：官方 2025/06/18 分割（188.65→47.16）；日／週／月、volume、latest、raw／adjusted 差異。
- 2317：2025/06 官方未有事件的 control，raw／adjusted 相同是正確結果。
- 6488（上櫃）：既有 267 根真實 native 與事件 captures；數值重播驗證，不冒充本輪即時 TPEx 查詢。
- 4763：本輪 TWSE 面額變更報表實查得到 2025/06/30 885→88.50，factor0.1。
- MA20/MA60、KD seed、EMA/MACD independent anchors；零 volume、missing/failing/empty upstream、fresh-but-stale-date cache、同日修訂、mode/timeframe 不混用、cold stock/history initialization、並發去重。
- 真實頁面：全部 adjusted providers 503 時 raw 指標仍有數值；retry 後真正 adjusted K；touch OHLC 958/961/946/946 → 953.94/956.93/941.99/941.99；最新收盤 1060 保留。週／月切換、返回 raw、同日改價重取 history 通過。

本輪額外 live TWSE raw 擷取：2330 425 根／最後 2026-10-05（月份完整）；2409 306 根／最後 2026-07-31（7 月份失敗）；0050 108 根／最後 2026-10-05（16 月份失敗）；2317 106 根／最後 2026-10-05（16 月份失敗）。缺漏明確記錄，不補假資料；僅作驗證 fixture，不能作 production static fallback。四個大範圍 action requests 本輪均未完成驗證（回應無法解析），因此不能宣稱官方全範圍 live adjusted 已通過。

FinMind、Yahoo、TPEx、正式 Site 網域不在此 managed network allowlist，不能 live acceptance；既有 captured fixtures 與 deterministic transport 分開標示。短月線 history 的 MA60、量比等所需根數不足仍會明示；不為成功標記捏造數字。

## 變更檔案

Core：lib/technical-view.ts、history-view.ts、official-stock-actions.ts、timeframes.ts、analysis.ts、app/api/stock/route.ts、app/page.tsx。

Refresh：lib/market-financial-revision.ts、market-quote-snapshot.ts、app/api/market-flow/route.ts、market-heatmap/route.ts、components/stock/market-hub.tsx；fund-flow-map.tsx 只增加 null 防護，資金公式不變。

測試／交付：tests/technical-pipeline.test.mjs、tests/fixtures/technical/、scripts/profile-technical-market.mjs、verify-technical-browser.mjs、verify-snapshot-refresh-browser.mjs、reports/technical-pipeline-verification.json、本 report、WORK_SITES_TECHNICAL_DEPLOYMENT.md。

## Deployment / Locked 狀態

**本輪未 Deploy / Publish，尚未達到兩個正式站可直接測試的完整驗收。需要到 Work + Sites 部署。**

此環境沒有 Sites deploy/publish tools 或 Cloudflare Site credentials，無法核對 workspace ownership、實際既有 D1、Site settings。不能使用 Cloudflare CLI 猜 target。

Unlocked V1 已知 ID `appgprj_6ac270c1a0a8819182d15e3cbf3ea4bb`；完整 URL 尚未從可信 metadata 取得，只見截圖的 hostname 尾段。Locked 已提供 URL `https://stock-lens-trial-jacky.jacky450710.chatgpt.site`，Project ID 尚未確認；不能把舊 `appgprj_6a9da4398718819193454b46079e2545` 猜成此站 ID。

現有 repository 是 Unlocked Core，包含無會員 gate 的 compatibility shim；**不可整包覆蓋 Locked server/auth 設定**。Trial 舊文件明示 iframe 共用 Core，Email/Auth/quota/admin 在 parent。已保留所有登入／trial bridge／Supabase shim 原檔；Locked 的完整 authenticated server source 不在此 checkout，因此不能宣稱會員實機驗收或其 production build 已完成。Work 必須在既有 Locked checkout 合併核心／或更新既有受控 embed Core，保留 parent auth/quota/admin 與正式 bindings。詳細步驟見 deployment guide。
