# 收盤後更新排程（尚未啟用）

程式提供 Cloudflare Worker 的 `scheduled(controller, env, ctx)` handler，使用目前 Worker 的 D1 `DB` binding，不需要新的資料庫或憑證。`post-close-schedule.json` 是待設定的 production 排程範本，**不是已生效的部署設定**。本輪沒有操作 Site 或建立排程。

部署此 commit 後，請在 Sites/Work 確認是否能設定 **此 Site 同一 Worker 的 scheduled event**。若能：設定下列 UTC cron（對應台灣週一至五）：

- `35,45,55 5 * * 1-5`
- `5,15,25,35,45,55 6-15 * * 1-5`

第一個 tick 台灣時間 13:35，之後每 10 分鐘。程式 16:00 後只在距上次檢查 30 分鐘後才抓官方資料，完成的市場不再查今日來源。每個 tick 最多補四個缺少的歷史交易日；兩市場今日完成且歷史建置達標後，其餘 tick 只讀狀態，不抓官方 API。週末直接跳過。休市日沒有官方當日完整資料就不會建立今日快照，保留上一個有效資料日。

若 Sites/Work 不提供原生 Worker scheduled event，**無人開頁時的收盤更新仍不會自行執行**；需平台方提供同一 Worker 的排程能力。本次歷史回補則會由既有頁面的 D1 metadata polling 啟動 `waitUntil` 背景工作，收盤前也能補上一有效資料日的歷史。工作有持久化進度與獨立 D1 job lease；不是每位訪客重新抓 30 日資料。沒有加入公開 scheduler refresh URL，也沒有啟用正式排程。詳見 `MARKET_HISTORY_BACKFILL.md`。

驗收：查看 `/api/market-status` 的 `checkedAt`、`coverage`、`nextCheckAt`；使用 scheduled event 測試觸發器確認 D1 的 `market-refresh:close-status:v1`，而不是只測 HTTP request。先立即寫入今日 summary/heatmap，歷史資料分批建置；前端每 60 秒（頁面可見時）只讀 D1，不重抓 upstream。租約五分鐘、每分鐘續租，手動與排程共用原子 D1 鎖。
