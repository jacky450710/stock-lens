# AGENTS.md

本文檔由 AI 程式工具（Codex、Gemini、Antigravity）與人類開發者共同遵守。

（2026-12-06：Gemini 起草，Codex 覆核通過；本文件取代 `deploy/pages` 現行 `AGENTS.md`。）

## 1. 專案簡介與目標

Stock Lens 為台股研究與籌碼分析平台，以 TWSE／TPEx 官方資料為資料來源目標，提供三大法人籌碼、均線扣抵、動態線型辨識等分析工具，目標為台股散戶提供可信任、標註來源的市場數據。

### README 現階段 7 大目標
1. 手機下拉重新整理「今日資金焦點」強制重抓最新資料。
2. MA5／MA10／MA20／MA60 扣抵值與均線方向推估。
3. 進出場與風報比忽略小 K 摩擦壓力，保留大 K、重要均線、缺口、前高低與箱型邊界。
4. 技術線型動態辨識（M／W、箱型、上升／下降趨勢、通道、三角、旗型、缺口）。
5. 底部「排行榜」更名「籌碼排行榜」，加入外資、投信、自營商、主動式與被動式 ETF 買超／賣超。
6. 瀑布圖改用細主題板塊 taxonomy，公司可有主分類、副分類與題材標籤。
7. 修復 8996 高力與其他上市／上櫃個股三大法人資料串接。

### 模組狀態（依 README 記載）
- **已建立**：TWSE 三大法人 adapter、`/api/institutional` API。
- **待接入**：TPEx adapter、歷史日 K、ETF 持股流向、細產業 taxonomy。

---

## 2. 分支與主線規則

- `deploy/pages` 為日常開發與 Cloudflare Pages 正式發布的工作主線。日常開發從最新 `origin/deploy/pages` 建立 `candidate/<任務名稱>`，依第 7 節完成發布檢查，再快轉推送通過檢查的提交。
- `main` 隨 `deploy/pages` 同步更新。同步作業從最新 `origin/main` 建立候選分支，依第 7 節完成 `main` 完整審查，取得最新候選 SHA 的獨立核准與正式授權後，由已安裝審查閘門的工作副本推送。
- 正式產品位於 `web/source/` 公開站與 `web/locked/` 付費會員站。`cloudflare-pages/` 保存部署設定，`nas-collector/` 負責 NAS 資料收集。根目錄仍保留 `app/`、`lib/` 與根 `package.json`（舊 Next.js 佈局遺留，非正式站入口）。雙站功能修改應在 `web/` 內進行，移植舊 PR 時依雙站布局調整；切勿在根目錄重建舊佈局，切勿將舊 PR 的根目錄改動直接合併進來。
- 正式站沿用 GitHub → Cloudflare Pages 發布流程（根 README「規劃部署至 Vercel」為舊述，以現行發布規則為準）。發布檢查結果與實際部署狀態分別記錄。
- 背景（2026-12-06 S1 快照）：`main` 最後提交於 2026-09-23，`deploy/pages` 領先 `main` 131 個提交（最新至 2026-12-05）；2026-11-15 提交 `15011cc` 完成雙站重構，正式產品移入 `web/`。

---

## 3. 目錄結構

- `web/source/`：公開站（Source），與 Locked 站共用資料、快取、指標與 UI，保留獨立登入、權限、額度與 HMAC。
- `web/locked/`：付費會員站（Locked），與 Source 站共用資料、快取、指標與 UI，保留獨立登入、權限、額度與 HMAC。
- `cloudflare-pages/`：Cloudflare Pages 部署設定。
- `nas-collector/`：NAS 資料收集。
- `tools/review/`：審查閘門工具（包含 `gate.mjs`、`policy.mjs`、`checks.mjs` 與 `README.md`）。審查細節見該 README，其發布前要求優先於舊文件的自動發布授權。
- `checkpoints/`：部署檢查點。
- `docs/`、`supabase/`：專案文件與 Supabase 相關檔案。
- 根目錄遺留：`app/`、`lib/`、根 `package.json` 等舊 Next.js 檔案仍存在於 `deploy/pages`，為 `main` 時代遺留佈局，非正式站入口。

---

## 4. 常用指令

### 根目錄指令
專案名稱 `stock-lens` 0.1.0（使用 Next.js 15.5.25、React 19.1.2、TypeScript 5.9.2；根 `package.json` 未提供 `lint` 或 `test` script）。根目錄指令屬於舊 Next.js 佈局與審查工具入口，正式雙站的建置與開發指令見下：
- `npm run dev`：執行 `next dev`
- `npm run build`：執行 `next build`
- `npm run start`：執行 `next start`
- `npm run typecheck`：執行 `tsc --noEmit`
- `npm run review`：執行 `node tools/review/gate.mjs run`
- `npm run review:report`：執行 `node tools/review/gate.mjs report`
- `npm run review:install`：執行 `node tools/review/gate.mjs install`

### 子站指令（`web/source/` 與 `web/locked/`）
兩站 npm scripts 相同（名稱 `site-creator-vinext-starter`，要求 Node >= 22.13.0；使用 Next 16.2.6、React 19.2.6、Vite 8.0.13、Wrangler 4.92.0、drizzle-orm 0.45.2、Tailwind 4.2.1）。Locked 另有 `@electric-sql/pglite` `0.3.14` 開發依賴：
- `npm run install:ci`：執行 `bash scripts/install-ci.sh`
- `npm run dev`：執行 `WRANGLER_LOG_PATH=.wrangler/wrangler.log vite`
- `npm run build`：執行 `bash scripts/build-verified.sh`
- `npm run start`：執行 `WRANGLER_LOG_PATH=.wrangler/wrangler.log vinext start`
- `npm run test`：執行 `npm run build && node --test tests/*.test.mjs`（先建置，再跑測試）
- `npm run lint`：執行 `bash scripts/sites-env.sh -- eslint . --ignore-pattern dist --ignore-pattern .next`
- `npm run db:generate`：執行 `bash scripts/sites-env.sh -- drizzle-kit generate`
- `npm run preview:premium`：執行 `vite --config preview/vite.config.ts`

---

## 5. 資料規則

- TWSE／TPEx 官方資料以伺服器端代理取得，避免前端 CORS 與快取失真。
- 每筆市場資料必須保留 `source`、`dataDate`、`fetchedAt`、`status`。
- 若今日官方資料尚未產生，自動退回最近有效交易日並標示 `stale`，不可將「未更新」誤判為「沒有法人交易」。
- 不捏造數據；有最新或前一交易日有效資料即呈現並標示日期。

---

## 6. 工作規則

1. 功能優先，採最小必要修改；不修改無關檔案，完成驗收後停止。
2. 不新增不必要的資料遮罩、防禦層或診斷模組；有最新或前一交易日有效資料即呈現並標示日期，不捏造數據。
3. 重用 Source／Locked 既有共用資料、快取、指標與 UI，避免重複實作；保留登入、權限、額度與 HMAC。
4. 不在沙盒反覆呼叫受限制的 Yahoo、TWSE、TPEx 或投信行情 API。
5. 日常修改只執行相關必要型別檢查與 Build；除非另有明確要求，不新增測試檔或執行全套／瀏覽器測試。
6. 集中一次推送 `deploy/pages`，沿用 GitHub → Cloudflare Pages；不部署舊 ChatGPT Sites。
7. 不修改 NAS SQLite 原始歷史、Cloud Sync 設定或 R2 歷史資料；不提交密鑰。T86 更正以「獨立 origin 疊加＋發新世代」處理，不得改寫 SQLite 原始列與已發布世代檔案（與 `nas-collector/minute_batch.py` MOPS 更正前例一致）。

---

## 7. 審查與發布門檻

審查細節以 [`tools/review/README.md`](tools/review/README.md) 為準；該文件記載的發布前要求優先於舊文件的自動發布授權。

### 工作分支與 `deploy/pages` 發布
- 從最新 `origin/deploy/pages` 建立 `candidate/<任務名稱>` 工作分支並提交修改。
- 執行 `npm run review`：依提交 SHA 對 Source 與 Locked 站各執行一次 `npm run build`，並比對共用檔案；三項通過顯示 `Pages 發布檢查 PASS` 後，可直接快轉推送該 SHA 至 `deploy/pages` 發布。可加帶 `-- --all` 參數執行進一步檢查。缺少獨立 PR 審查或外部實測不阻擋 Pages 發布；推送後依既有 Cloudflare Pages 流程記錄實際部署狀態。發布檢查通過與實際部署成功分開記錄。
- 獨立審查與外部實測可附於報告；未驗證的項目列為 `NOT VERIFIED`，不影響 Pages 發布檢查。

### `main` 分支完整審查
- 從最新 `origin/main` 建立候選分支，執行 `npm run review -- --target main`。
- 依變更範圍驗證共用檔案、Pages 建置、唯讀路由、鎖版 Gateway 與扣次、NAS 相容性，以及差異和憑證格式。
- 候選提交必須由「非作者且非共同作者」審查最新 SHA，具備資安與回歸證據；使用 `npm run review:report -- --pr <編號>` 記錄核准。
- 若審查發現問題，直接在同一候選分支修正並重跑，最多進行三輪。必要實測或獨立審查暫不可用時，保留證據並標記 `NOT VERIFIED`，不以重跑代替補證。第三輪仍未通過則停止並回報。
- 正式推送條件：完整審查 PASS，且倉庫擁有者在同一 PR 留下 `/release <完整 SHA> main`（正式授權）；要取消時留下同 SHA、同分支的 `/hold`。
- 正式推送必須由已安裝審查閘門的工作副本執行（先執行 `npm run review:install`）。閘門依分支驗證確切候選、遠端現行 SHA、快轉關係與原始檢查日誌。候選分支推送不觸發閘門；本機閘門無法攔截 GitHub 網頁上的合併。
- 測試在暫存目錄執行，子程序不繼承部署金鑰。

### 審查範圍與問題分級
- **審查範圍**：既有功能（正常入口、錯誤與舊版快取、空資料與交易日換日、UI 回歸）、實際資料正確性與公式（日線及盤中期別、完整視窗、上市櫃與 ETF、精度、單位及資料日期；確認缺值與零的區別，避免混用成交量口徑）、來源與備援（R2 世代與來源優先順序、格式、逾時、限流和備援，確認失敗不覆蓋可信資料）、資安與資料庫（寫入與唯讀邊界、SQL／SQLite 及資料格式向後相容、備份及回退、密鑰與日誌不外露）、會員（匿名拒絕、身分與角色隔離、授權時間、額度、未完成不扣額及同股同日重試去重）、兩站（共享檔案與功能一致，各自的站點身份、權限、HMAC、Reader 與部署設定依其合約保留）。依變更範圍重用現有建置、測試與發布流程。
- **問題分級**：P0（秘密或會員資料外洩、繞過權限或扣額、破壞資料）、P1（核心功能不可用、重大資料／公式錯誤、必要回歸或資安檢查失敗）、P2（局部功能退化、可安全繞過或有限影響）、P3（文字、樣式或低風險維護問題）。未修復的 P0／P1 必須阻擋；剩餘 P2／P3 必須寫入風險，並由獨立審查者在核准時確認。報告需包含確切提交、修改清單、實際執行證據、尚未解決項目與部署風險；每項問題須記錄位置、原因、影響、修復方式及狀態。
- **標記規則**：模擬資料只列為 `FIXTURE ONLY`；未執行或無法證實的項目列為 `NOT VERIFIED`，不可標示為 PASS。`PASS` 只代表該列已執行並通過。不以重跑代替補證。第三輪仍未通過則停止並回報。
- **證據與報告**：實測證據應綁定候選 SHA，不同提交的結果不能沿用；行情對照使用有日期的原始來源及同版本實例；資料庫或發布修改須保留相應的備份、還原或回退證據。扣額僅能以測試會員主動驗證，帳密、Session、金鑰、會員個資不進報告。可用 `npm run review:report -- --pr <編號> --evidence <實測檔案位置>` 補入證據；每輪的報告與原始日誌存在 `stock-lens-review/<任務名稱>/round-N/`。
- **閘門機制**：正式推送必須通過對應分支的 pre-push 閘門。保留原部署架構及各站權限，不另增 GitHub Actions、獨立 Worker 或其他未授權流程。非作者審查為 `main` 發版的硬性門檻；`deploy/pages` 的 Pages 發布以 `npm run review` 檢查 PASS 為門檻，缺少獨立審查不阻擋發布。

---

## 8. 機密與資料保護

- 不得提交金鑰、連線字串等機密（全年適用，不限公開期間）；本專案包含 Locked／Premium 會員與 Gateway／扣次設計，需特別注意。
- 不修改 NAS SQLite 原始歷史、Cloud Sync 設定或 R2 歷史資料。
- 不在沙盒反覆呼叫受限制的 Yahoo、TWSE、TPEx 或投信行情 API。
- 狀態註記（2026-12-06）：倉庫目前為公開狀態，係為申請 Claude for Open Source 於 2026-12-06 臨時改為公開，預計 2026-12-12 前後改回私人。改回私人後請更新本節。

---

## 9. PR 流程

### 往 `deploy/pages`（日常發布）
1. 從最新 `origin/deploy/pages` 開啟 `candidate/<任務名稱>` 工作分支並提交修改。
2. 依第 7 節執行 `npm run review` 並取得 `Pages 發布檢查 PASS`。
3. 檢查通過後可直接快轉推送該 SHA 至 `deploy/pages`；日常修改不強制開 Draft PR。

### 往 `main`（同步與發版）
1. 從最新 `origin/main` 開啟候選分支。
2. 依第 7 節完成 `main` 完整審查，取得獨立審查者對最新 SHA 的核准。
3. 倉庫擁有者在同一 PR 留下 `/release <完整 SHA> main` 正式授權後，由已安裝審查閘門的工作副本推送（見第 7 節）。

---

## 10. 已決定事項與待確認事項

1. **工作主線**：日常開發及 Pages 發布以 `deploy/pages` 為主線，`main` 隨 `deploy/pages` 同步更新。同步至 `main` 依第 7 節的完整審查與授權流程辦理。（2026-12-06 使用者已決定）
2. **審查門檻**：維持現行 [`tools/review`](tools/review/README.md) 制度。`deploy/pages` 須通過 Source 與 Locked 各一次建置及共用檔案一致性檢查。`main` 須通過完整審查，並具備資安、回歸證據、非作者且非共同作者對最新候選 SHA 的核准，以及倉庫擁有者對同一 SHA 的正式授權。（2026-12-06 使用者已決定）
3. **文件替換**：本文件經 Codex 覆核通過（2026-12-06），待放置進 `deploy/pages` 取代現行 `AGENTS.md`。
4. **獨立審查豁免（2026-12-06）**：本倉庫為單人持有，無符合資格的第二審查者。本次 `main` 同步正式豁免 GitHub 非作者核准，改採 Gemini 站外獨立審查及擁有者 `/release` 授權。範圍與執行方式見 [`tools/review/README.md` 的「正式豁免記錄」](tools/review/README.md#正式豁免記錄)及 `policy.mjs` 的 `EXEMPTION`。
