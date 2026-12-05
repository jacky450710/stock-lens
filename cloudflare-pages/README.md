# Stock Lens：Cloudflare Pages 自動更新（不需每天傳 ZIP）

目前：已準備程式與自動部署入口；**尚未取得 NAS／Cloudflare 執行權限，尚未在帳號建立或驗收 Pages**。本機連線 api.cloudflare.com 被代理 CONNECT 403 攔截，不能靠 Account ID 完成部署。

GitHub：`https://github.com/jacky450710/stock-lens`，私人倉庫，專用分支 `deploy/pages`。
`web/source` 是無鎖版，`web/locked` 是原會員鎖版；原有 NAS 收集器目錄保留。兩版仍是完整 Worker/API 應用，**不能只把 dist/client 當靜態網站上傳**。

## 建議方式：直接 GitHub → Cloudflare Pages（首次設定後自動發布）

在 Cloudflare：Workers & Pages → Create → Pages → Connect to Git，選取上述私人 Repo，分別建立兩個專案：

| 設定 | 無鎖版 | 鎖版 |
|---|---|---|
| 建議專案名稱（須由 Cloudflare 成功建立，非已開通網址） | stock-lens-unlocked-jacky | stock-lens-locked-jacky |
| Production branch | deploy/pages | deploy/pages |
| Root directory | web/source | web/locked |
| Framework | None | None |
| Build command | node ../../cloudflare-pages/build.mjs | node ../../cloudflare-pages/build.mjs |
| Output directory | pages-dist | pages-dist |
| NODE_VERSION | 22 | 22 |

兩版 Functions compatibility flags 設定 `nodejs_compat`，compatibility date `2026-11-15`。原有模式、R2 唯讀鍵、會員 Gateway 與雙版 HMAC 密鑰，依兩份 secrets.example.json 名稱設在 Pages「Settings → Variables and Secrets」，**不要提交實際值到 GitHub，也不要貼聊天**。`SOURCE_PROJECT` 如改名，兩版建置都要一致；Locked 的 `LOCKED_V2_MARKET_READER_URL` 必須是新 Pages Source 的 `/api/locked-v2-market-reader`。建置只在臨時工作區調整精確 Reader 網域釘選，沒有取消 HMAC／登入／額度驗證。

Source 先上線，再部署 Locked。會員帳號、額度與 Supabase Gateway 沿用既有服務，不建立或搬移會員 DB；換網域需在新站重新登入。若既有服務有額外網域白名單，須先核對，再驗收登入與額度。不能以首頁 HTTP 200 宣稱會員功能已驗收。

以後更新此分支即可觸發 Git 連動。若選此方式，不要同時啟用下方 NAS 發布排程，避免雙重部署。

若 Git 建置在 Cloudflare 佇列停留超過 90 秒，既有 GitHub 發布流程會先確認當前提交仍是 `deploy/pages` 的最新提交，再使用同一套 Pages 建置指令，將成品直接送到原專案。上傳沿用原專案設定與網域，並核對 Cloudflare 回報的正式部署提交。

## 替代方式：DSM → Git pull → 建置 → Cloudflare Pages

僅在不採用原生 Git 連動時使用。首次將本資料夾內容放到 `/volume1/docker/stock-lens-pages/`（不要放進 nas-collector/data）。DS920+ 已有 Container Manager 即可，不改原收集器或 Cloud Sync。

1. 複製 deploy.env.example 為 deploy.env。
2. 建立 Cloudflare 自訂 API Token：**Account → Cloudflare Pages → Edit**，只選帳號 `f3daff96c8ef17ca3dc70c3ef051546e`。本腳本不建立 DB／Bucket／DNS，無需那些 Edit 權限。填到 NAS 的 CLOUDFLARE_API_TOKEN。
3. 因 GitHub Repo 是私人，建立只限 `jacky450710/stock-lens`、**Contents: Read** 的 fine-grained Token，填到 GITHUB_READ_TOKEN。不是推送權限。
4. 複製 source-secrets.example.json 與 locked-secrets.example.json，移除 `.example` 為 source-secrets.json、locked-secrets.json，填入既有伺服器端設定。兩版 Reader secret 必須一致；Gateway 使用 Pages 專用密鑰，與 Supabase `LOCKED_V2_GATEWAY_PAGES_SECRET` 配對；保留原 Supabase `LOCKED_V2_GATEWAY_SECRET` 供既有 Sites 使用。三份私密檔案設 600；腳本也會處理權限。勿同步到 R2、勿加入 Git。
5. 保持 PAGES_DRY_RUN=1，手動執行一次下列唯一指令，應得 DRY_RUN_BUILT_NOT_PUBLISHED。再改 PAGES_DRY_RUN=0 手動執行，檢查 state/last-run.json 得 DUAL_PUBLISHED，兩個 deploymentId 及公開 URL 均有回執。
6. 實機檢查：不用 ChatGPT 登入可打開 Source；Locked 可顯示自有登入介面、未登入 API 仍被拒絕。正式會員登入後測 3701／1802、K 線、額度與登出。核對通過後才啟用 DSM 每5分鐘排程。

DSM「使用者定義的指令碼」唯一指令（執行使用者需有 Docker 權限）：

```sh
/bin/sh /volume1/docker/stock-lens-pages/deploy-nas.sh
```

相同 Git commit 與設定摘要不重複部署。兩版先全部 Build 成功才開始 Source→Locked 發布。每站以 Cloudflare canonical deployment 成功回執、首頁 HTTP 200 核對；另驗證 Source R2 generationId 可讀與 Locked 匿名 API 被拒絕。雙站無原子切換，若 Source 成功、Locked 失敗，回報 PARTIAL_DEPLOYMENT_RETRY_REQUIRED，下次續試，不假稱雙站成功。建置失敗不推送。保留上次成功狀態與詳細 logs；僅清理此獨立 builds/ 的舊建置，保留目前與前次。絕不掛載、清空 SQLite 或 NAS data/。

本腳本需 NAS 可連 GitHub、npm 與 api.cloudflare.com。NAS 實機、R2 與會員端對端驗收尚未執行；本地語法／封裝測試不是雲端發布回執。
