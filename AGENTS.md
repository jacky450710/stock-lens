# Stock Lens 工作規則

- 功能優先，採最小必要修改；不修改無關檔案，完成驗收後停止。
- 不新增不必要的資料遮罩、防禦層或診斷模組；有最新或前一交易日有效資料即呈現並標示日期，不捏造數據。
- 重用 Source／Locked 既有共用資料、快取、指標與 UI，避免重複實作；保留登入、權限、額度與 HMAC。
- 不在沙盒反覆呼叫受限制的 Yahoo、TWSE、TPEx 或投信行情 API。
- 日常修改只執行相關必要型別檢查與 Build；除非另有明確要求，不新增測試檔或執行全套／瀏覽器測試。
- 集中一次推送 deploy/pages，沿用 GitHub → Cloudflare Pages；不部署舊 ChatGPT Sites。
- 不修改 NAS SQLite 原始歷史、Cloud Sync 設定或 R2 歷史資料；不提交密鑰。
