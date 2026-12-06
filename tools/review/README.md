# Stock Lens Code Review

這套工具在既有 Git 候選分支執行。正式站仍由原本 GitHub → Cloudflare Pages 發布。候選驗收器只讀 GitHub 審查資料，不執行發布指令。

## Cloudflare Pages 發布

1. 從最新的 `origin/deploy/pages` 開 `candidate/<任務名稱>` 並提交修改。
2. 執行 `npm run review`。工具按提交 SHA 執行 Source 與 Locked 的 `npm run build`（透過現有的 Pages 建置入口），並比對共用檔案。三項通過時，報告將顯示 `Pages 發布檢查 PASS`。
3. 可直接快轉推送該 SHA 至 `deploy/pages`，由原 GitHub → Cloudflare Pages 流程發布。檢查通過與正式部署成功分開記錄。

如需進一步檢查，使用 `npm run review -- --all`。獨立審查與外部實測可附於報告，未驗證的項目列為 `NOT VERIFIED`，不影響 Pages 發布檢查。

## main 完整審查

從最新 `origin/main` 建立候選分支並執行 `npm run review -- --target main`。依變更範圍驗證共用檔案、Pages 建置、唯讀路由、鎖版 Gateway 與扣次、NAS 相容性，以及差異和憑證格式。候選需由非作者且非共同作者審查最新 SHA。使用 `npm run review:report -- --pr <編號>` 記錄核准。收到具體問題後在同一候選分支修正並重跑，最多三輪。測試在暫存目錄執行，子程序不繼承部署金鑰。

## 正式豁免記錄

2026-12-06，倉庫擁有者 jacky450710 正式決定，本倉庫為單人持有，GitHub 上無符合資格的第二審查者。本次 `main` 同步豁免 GitHub 非作者核准，改採 Gemini 站外獨立審查及擁有者 `/release` 授權。

豁免編號為 `exempt-main-sync-2026-12-06`，範圍僅限 2026-12-06 決定的這次同步，目標為 `main`，候選分支為 `candidate/main-sync`。閘門透過 `policy.mjs` 的 `EXEMPTION` 強制檢查範圍，超出範圍不適用。口頭豁免無效，本次豁免以本記錄與閘門程式為準。

完成 Gemini 審查後，使用 `npm run review:report -- --pr <編號> --evidence <實測檔案>` 補入 `exemption` 物件，其中 `id`、`decidedBy`、`decidedAt`、`operation`、`target`、`branch` 須與 `EXEMPTION` 相同。`reviewer` 填 `Gemini`，`head` 填已審查的完整候選 SHA，`reviewedAt` 填實際審查完成的 ISO 時間。GitHub 有未解決的變更請求時，仍須先解決。擁有者須在完成審查後於同一 PR 留下該 SHA 的 `/release`，留言須保留原始內容。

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

在有推送權限的工作副本執行 `npm run review:install`。閘門依分支驗證確切候選、遠端現行 SHA、快轉關係與原始檢查日誌。Pages 驗證兩站建置和共用檔案。候選分支推送不觸發閘門。

推送 `main` 仍需要完整審查 PASS。倉庫擁有者應在獨立核准後於同一 PR 留下 `/release <完整 SHA> main`。要取消時留下同 SHA、同分支的 `/hold`。本機閘門無法攔截 GitHub 網頁上的合併。正式發布請由安裝了閘門的工作副本推送。
