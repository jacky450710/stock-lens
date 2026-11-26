# Stock Lens Code Review

這套工具在既有 Git 候選分支執行。正式站仍由原本 GitHub → Cloudflare Pages 發布。候選驗收器只讀 GitHub 審查資料，不執行發布指令。

## 每次修改完成

1. 從最新正式基準開 `candidate/<任務名稱>`，提交候選修改。執行 `npm run review`。預設比較 `origin/deploy/pages`，若正式目標是 `main`，使用 `npm run review -- --target main`。基準確認用 `git fetch origin deploy/pages`；工具會攔下較新正式版本被舊候選覆蓋。
2. 工具擷取候選的確切 SHA，檢查差異、高可信度憑證格式及雙站共享檔案。依範圍跑既有 Pages 建置、Source 唯讀路由、Locked 資安／Gateway／扣次回歸、雙站功能和 NAS 檢查。一般變更不掃全套，`npm run review -- --all` 可加跑全部核心驗收。建置重用現有 `cloudflare-pages/build.mjs`，需要 Node、npm 和安裝相依套件所需的 npm 快取或網路。測試在暫存目錄，子程序不繼承部署金鑰。驗收不呼叫正式會員、R2 寫入或 NAS 工作。
3. 針對此候選開 GitHub PR，由非作者且非共同作者的 repo 審查者檢查下面的清單。需對最新 SHA 核准、處理未解決的變更請求。工具以 `gh` 唯讀取得 PR 審查證據，舊 SHA 核准或自己核准皆無效。可在執行時提供 `--pr <編號>`，或用 `npm run review:report -- --pr <編號>` 補入。
4. 修改代理收到具體問題後，在同一候選分支直接修復，提交後重跑。每次 `npm run review` 記一輪，工具拒絕第四輪。同一任務保留分支名稱與驗收紀錄。若只是在等獨立核准或補實測證據，執行 `review:report` 更新文件即可。三輪未過就停止並交付未解決清單。

## 獨立審查範圍

| 面向 | 核對內容 |
|---|---|
| 既有功能 | 正常入口、錯誤與舊版快取、空資料與交易日換日、UI 回歸 |
| 資料與公式 | 日線及盤中期別、完整視窗、上市櫃與 ETF、精度、單位及資料日期。確認缺值與零的區別，避免混用成交量口徑 |
| 來源與備援 | R2 世代與來源優先順序、格式、逾時、限流和備援，確認失敗不覆蓋可信資料 |
| 資安與資料庫 | 寫入與唯讀邊界、SQL/SQLite 及資料格式向後相容、備份及回退、密鑰與日誌不外露 |
| 會員 | 匿名拒絕、身分與角色隔離、授權時間、額度、未完成不扣額及同股同日重試去重 |
| 兩站 | 共享檔案與功能一致，各自的站點身份、權限、HMAC、Reader 與部署設定依其合約保留 |

| 等級 | 判定 |
|---|---|
| P0 | 秘密或會員資料外洩、繞過權限或扣額、破壞資料 |
| P1 | 核心功能不可用、重大資料／公式錯誤、必要回歸或資安檢查失敗 |
| P2 | 局部功能退化、可安全繞過或有限影響 |
| P3 | 文字、樣式或低風險維護問題 |

未修復 P0／P1 必須阻擋。剩餘 P2／P3 必須寫入風險，並由獨立審查者在核准時確認。

## 證據與報告

`PASS` 只代表該列已執行並通過。隔離驗證一律標 `FIXTURE ONLY`，正式環境、真實行情及真實會員額度以實測為準。未執行、缺原始證據、站點無法登入或來源限流時用 `NOT VERIFIED`。必要實測缺件會阻擋。查核實際交易日、價格或指標時，用有日期的原始來源與同版本實例做對照。資料庫或發布修改須保留相應的備份、還原或回退證據。禁止使用非測試會員來主動驗證扣額。

`npm run review:report -- --pr 123 --evidence /安全位置/實測.json` 可補入以下格式。證據須指向本 SHA 的實際環境與結果，檔案可填真實回應的保存位置、報表或唯讀日誌。帳密、Session、金鑰、會員個資不進報告。以下是待補證據的範例。

```json
{
  "head": "<候選提交的完整 SHA>",
  "live": [{"id": "member", "status": "NOT VERIFIED"}],
  "findings": [
    {"severity": "P2", "state": "OPEN", "location": "檔案:行號", "cause": "原因", "impact": "影響", "fix": "修復方式"}
  ],
  "risks": ["待實測的情境或發布風險"]
}
```

實測 `PASS`／`FAIL` 另需 `method: "real"`、`environment`（`existing-preview`、`isolated-real-service` 或 `production-readonly`）、`at`（ISO 時間）、`reference`（原始證據位置）、`observed`（觀察到的值及結果）。可用實測 ID 為 `market`、`fallback`、`database`、`member`、`runtime`。不同提交的結果不能沿用。測試會員應先在既有授權環境驗證，正式部署後的額度確認另列結果。

每輪的 `report.md`、`report.json` 與原始日誌存在 Git 共用目錄的 `stock-lens-review/<任務名稱>/round-N/`。報告有變更清單、檢查時間、日誌雜湊、獨立審查、問題及風險，並將正式發布狀態獨立列出。

## 正式分支閘門

每個有推送權限的工作副本執行一次 `npm run review:install`。安裝會保留既有的非本專案 hook。若原本已有 hook，將本專案的 pre-push 檢查接入原 hook；禁止覆寫別人的流程。安裝後會對 `main` 與 `deploy/pages` 驗證確切候選、遠端現行 SHA、快轉關係、必要原始日誌、獨立審查及發布權限。候選分支推送不會觸發該閘門。

正式發布須由 repo 擁有者在獨立核准後對同一 PR 留下明確的 `/release <完整 SHA> deploy/pages`（若目標為 main，寫 main）。要取消時留下同 SHA、同分支的 `/hold`。收到授權後更新報告，確定顯示 PASS，再由安裝了閘門的工作副本推送同一 SHA。GitHub PR 頁面直接合併與 `--no-verify` 會繞開本機 hook，依專案流程禁止。私人 repo 若未具備 GitHub 分支保護，工作副本之外的操作無法由本機工具攔截。部署、帳號和 Cloudflare 設定仍走既有流程。
