# Stock Lens 工作規則

- 功能優先，採最小必要修改；不修改無關檔案，完成驗收後停止。
- 不新增不必要的資料遮罩、防禦層或診斷模組；有最新或前一交易日有效資料即呈現並標示日期，不捏造數據。
- 重用 Source／Locked 既有共用資料、快取、指標與 UI，避免重複實作；保留登入、權限、額度與 HMAC。
- 不在沙盒反覆呼叫受限制的 Yahoo、TWSE、TPEx 或投信行情 API。
- 日常修改只執行相關必要型別檢查與 Build；除非另有明確要求，不新增測試檔或執行全套／瀏覽器測試。
- 集中一次推送 deploy/pages，沿用 GitHub → Cloudflare Pages；不部署舊 ChatGPT Sites。
- 不修改 NAS SQLite 原始歷史、Cloud Sync 設定或 R2 歷史資料；不提交密鑰。

## Code Review Rules

- 從正式目標的最新提交開工作分支。提交後可用 `npm run review` 保存檢查證據。
- 專案擁有者授權 `deploy/pages` 在 Source 與 Locked 各一次 `npm run build` 及共用檔案一致性檢查通過後直接快轉推送。缺少獨立 PR 審查或外部實測不阻擋 Pages 發布。推送後依既有 Cloudflare Pages 流程記錄實際部署狀態。
- `main` 須在 `candidate/<任務名稱>` 取得獨立審查、資安與回歸證據，並取得該提交的正式授權。審查人不得為該候選的作者或共同作者。
- 執行完整審查時應檢查舊功能、實際資料正確性、公式與單位、API 備援及快取、資料庫變更、Locked／Unlocked 功能一致性、各自權限、會員額度與同股同日去重。依變更範圍重用現有建置、測試和發布流程。
- 代理發現問題時，直接在同一候選分支修正並提交，再重跑審查、資安與回歸。每任務最多三輪，實測或獨立審查暫不可用時保留證據並標記 `NOT VERIFIED`，不以重跑代替補證。第三輪仍未通過則停止並回報。
- 問題分級為 P0／P1／P2／P3，每項記位置、原因、影響、修復及目前狀態。報告要有確切提交、修改清單、實際執行證據、尚未解決項目與部署風險。模擬資料只列為 `FIXTURE ONLY`。未執行或無法證實的項目列為 `NOT VERIFIED`，不可寫成 PASS。
- 正式推送必須通過對應分支的 pre-push 閘門。保留原部署架構及各站權限，不另增 GitHub Actions、獨立 Worker 或其他未授權流程。
- 工具入口、證據格式及正式發布順序見 [Stock Lens Code Review](tools/review/README.md)。這屬於發布前要求，優先適用於舊文件中的自動發布授權。
