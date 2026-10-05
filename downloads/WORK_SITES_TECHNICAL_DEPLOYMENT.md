# Work + Sites：既有兩站的技術核心更新

本任務已完成本地核心實作／相關測試／production build；沒有 Sites 發布能力，未建立或修改任何 Site。這份完整 ZIP 的來源 commit 請讀 `VERSION_MANIFEST.json`，不可將舊報告的 SHA 當成本次版本。

## 目標必須先讀既有 metadata 確認

| 目標 | 已知 Project ID | 正式 URL |
| --- | --- | --- |
| Stock Lens V1 – Unlocked | appgprj_6ac270c1a0a8819182d15e3cbf3ea4bb | 尚待從此既有 Site metadata 取得完整 URL；截圖僅顯示 jacky-peggy-6679.chatgpt.site 尾段 |
| 既有 Locked / Trial | 尚未確認 | https://stock-lens-trial-jacky.jacky450710.chatgpt.site |

舊 appgprj_6a9da4398718819193454b46079e2545 歸屬尚未確認，不可擅自套用。Workspace 必須讀現有 Sites metadata 核對，不能從舊文字記錄推定 workspace ownership。不得建立任何替代站，也不得 Deploy 到舊 Unlocked stock-lens-unlocked-jacky 網址。

## 更新方式

1. 保留兩站 URL／slug、D1 binding 與資料、既有 secrets/env、production settings。先取得目前兩站 source checkpoint 與設定參考；禁止 reset、recreate、delete、資料清空或 auth migration。
2. Unlocked：使用 ZIP 完整修正 source，建置根 `sites-source/`，沿用既有 deployment adapter/settings。
3. Locked：**不能將本 Unlocked 專案整包覆蓋 Locked source**。本 repo 的 supabase-server 是 Unlocked 無 gate compatibility shim。必須取得原 Locked authenticated source，保留 Email registration/verification/login、會員、試用計次、人工後台權限與原 protected route。
4. 若 Locked 仍為文件記載的 parent+iframe 方式，更新既有 Core embed 指向核對後的既有 Unlocked V1 URL，保留 parent 的 stock-lens:trial-analysis／result bridge、Email/quota/admin。若需要同步 protected API 的核心，合併 stockData / technical history helpers，保留原授權與扣次數 wrapper；不得用本 Unlocked 的 POST wrapper 取代它。原 iframe trusted origin 的驗證也要保留。
5. 共用核心改動：lib/{technical-view,official-stock-actions,history-view,timeframes,analysis,market-financial-revision,market-quote-snapshot}.ts；stock route 的資料核心／history；page 的 effective series；market-flow/market-heatmap 的內容 revision/dedup；MarketHub snapshot-first；FundFlowMap null guard。依 `checkpoints/technical-pipeline.patch` 合併實際差異，而非搬動其他 auth/runtime 檔。
6. 本輪不需要新的 D1 schema。history cache 升為 v5，會重新驗證來源；舊 records 不必刪除。Cold Core D1 的 history read 可安全建立官方 native stock snapshot，並發初始化有 dedup。
7. 舊原始 raw cache 的 technicalDataVersion 不符時會提示背景重驗；不要手動把 stale adjusted data 標成成功。
8. 沿用既有 FINMIND_TOKEN（若有）、MARKET_SOURCE_PROXY_URL / MARKET_SOURCE_PROXY_ANON_KEY（若已設定）。ZIP 不帶實際 secret。TWSE corporate-action 公開端點不需要新 credential；TPEx 不會錯用 TWSE 事件源。若 FinMind/Yahoo 在正式 runtime 都拒絕 adjusted，顯示真實原因與 raw fallback，不能宣稱 adjusted 已完成；必要時由可管理 workspace 綁定授權 token，不能從舊站複製或猜值。
9. 兩份 source 各自 build 後，只更新核對過的既有 Sites。保留原設定；若目標或 auth wrapper 無法確認，停止該站，不建立新 Site。

## 發布後 smoke test（目前尚未執行）

- Unlocked 免登入，Locked Email 登入、Email 驗證、會員、計次與人工權限保持原狀；不要使用正式會員資料做破壞性測試。
- 2330、2409、0050、2317、6488：raw/adjusted、日/週/月、MA5/10/20/60、KD、MACD、成交量/量比、支撐壓力與總覽，記錄实际 source/date/error 及數值。
- 0050 split、2409 capital reduction、2330 dividend、4763 par change：歷史 adjusted OHLC 方向正確，最新 native OHLC 與實際收盤一致，volume 不套 price factor。
- 強制全部 adjusted sources 不可用時仍有 raw 技術分析，正確 mode/status；恢复後 retry 真正取得 adjusted series。
- Locked 第一次看從未在 Core 分析過的 symbol，history cold initialization 正常；指標不需重扣主分析次數，登入 gate 不得繞過。
- Bubble 首先讀原有效快照，刷新中不清空；正式 cold/warm/snapshot 時間另量測。報告內 0.387/0.228/0.078 秒只屬本地固定 fixture benchmark。
- 比較更新前後兩站的 URL、Site ID、D1 binding、auth設定與正式 secrets 名稱；紀錄各自 deployment/version。兩站尚未取得正式驗證，不能以 unit/build 結果宣稱產品正式完成。
