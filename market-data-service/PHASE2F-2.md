# Phase 2F-2 — 離線安全部署準備（2026-10-17）

Baseline：`f31f5faa9f069344981936dfe335d51e65e2948b`。
分支：`feature/stock-lens-market-test-config`。
本工具只輸出本地計畫、離線 bundle 和人工清單，**不是部署授權或部署器**。

## 固定目標與安全邊界

| 項目 | 值 |
| --- | --- |
| 環境 | 明確 `test`，沒有預設環境 |
| Account | `f3daff96c8ef17ca3dc70c3ef051546e` |
| Worker | `stock-lens-market-data-test` |
| D1 | `stock-lens-market-test` |
| Database ID | `bdcfcca3-b13e-4fd4-95aa-62d370a53565` |
| Binding | `MARKET_DB` |
| 三個功能開關 | 全部字串 `0` |
| Cron | 明確空陣列 |
| workers_dev / preview_urls | `false` / `false` |

帳戶／D1 歸屬與同名 Worker 不存在仍是 **owner-reported**，沒有 API 證據。
`offlineReady:true` 只代表本地檢查通過；`deploymentReady` 永遠 `false`。
D1 的 `remote:false` 是開發綁定選項，不是已部署 Worker 的遠端寫入權限防線。

新工具不匯入 Wrangler、Auth SDK 或 dotenv，不讀取 `.dev.vars`、OAuth/API token，
不執行 deploy（含 Wrangler dry-run deploy）、migration、SQL、Secrets、登入或遠端 API。
Git 子程序只作本地核對，停用 fsmonitor、全域／系統設定與 lazy fetch，並禁止 Git transport，沒有 fetch/push。
離線 esbuild 無 plugins、無 build hooks、不執行 Worker。
現有 `wrangler-local.sh` 逐字保持 baseline 版本。

## 執行前置

需要 Git、Node >=24、repo 根目錄已安裝的 dependencies。
必須從完整、正常 Git checkout 操作；資料夾拷貝、錯誤分支或無法驗證 baseline 祖先均拒絕。
先 review 並提交已授權變更。已追蹤的 staged/unstaged 修改及未忽略的 untracked 檔案
都會阻擋，沒有 allow-dirty 參數。`.local/` 等已忽略的產物不構成修改。

### Linux / WSL2 / Windows Node

```sh
cd market-data-service
npm run prepare:test:deployment -- --env test
```

或直接使用 Node（同一核心，不依賴 Bash）：

```sh
node scripts/prepare-test-deployment.mjs --env test
```

### Windows PowerShell

```powershell
cd market-data-service
.\scripts\prepare-test-deployment.ps1 -Environment test
```

Wrapper 採 PowerShell 5.1 可用語法，不修改 execution policy；若公司或系統政策禁止
執行本地 ps1，停止並依擁有者既有政策處理，或直接使用上方 Node 核心，不繞過政策。
PowerShell 7/Linux 實際執行不等於 Windows 5.1/Windows 7 已驗收。
原生 Windows 的備份/POSIX 工具限制仍依 README，本輪沒有宣稱修復。

## 輸出與對帳

每次建立獨立、被 Git 忽略的 `.local/deployment-plans/<random-id>/`：

- `plan.json`：Git commit、固定目標、設定 SHA-256、bundle SHA-256/長度、
  0001/0002 migration SHA-256（狀態 `not run`）、人工清單 SHA-256。
- `worker.mjs`：離線編譯，不執行、不上傳。
- `MANUAL-CHECKLIST.md`：未來獨立授權及驗收條件；不提供可執行部署捷徑。

計畫在 build 前後核對乾淨 Git、同一 HEAD 與設定內容；期間變更即拒絕。
輸出路徑必須在 repo 內，拒絕 symlink 目錄與覆寫既有檔案。
內容是公開程式碼與非敏感設定，不包含 Secret、正式資料或備份。
保留 `remoteActions:[]`，不將計畫視為官方帳戶查驗或遠端相容性證據。

## 阻擋條件

- 沒有明確 `--env test`、額外參數、預設／production 環境。
- Git 根目錄不符、非指定分支、baseline 祖先無法確認、dirty/untracked 工作樹。
- 帳戶、Worker、D1 名稱／UUID／binding 不符或額外 D1 綁定。
- 任一功能開關不是字串 `0`；Cron 非空或缺少明確空清單。
- public/preview URL 啟用；任何 route/domain 設定（即使空 route 欄位）。
- root/test build hook、assets、queue、workflow、unsafe binding、額外 env、
  Secrets 類變數或其他不在明確 allowlist 的設定。只加未知欄位也拒絕。
- build 期間 Git/設定改變、產物數量錯誤、輸出未忽略或路徑不安全。

失敗不會呼叫遠端工具，錯誤輸出僅固定錯誤碼，不輸出 config/diff/憑證內容。

## 未來首次「停用狀態」部署：另行授權

1. 擁有者另行授權唯讀核對帳戶、D1 歸屬與 Worker 名稱可用性；本輪未做。
2. 核對 clean commit、計畫的設定/bundle hash，確認三開關為 0、無 Cron/公開入口。
3. 另行批准 **僅建立並部署指定停用 Worker**；不要連帶執行 migration、seed、
   Secrets、正式取數、Writer、排程或 Premium 接入。此工具不能代為執行。
4. 由授權部署環境確認沒有隱含 hook/資源變更；本輪不提供部署命令或權限。
5. 部署後以受支援唯讀介面核對版本與綁定、無 Route/Domain/Cron、服務停用、
   Secrets 未配置、沒有 DB 操作；若不能安全呼叫，將 runtime 驗收標示未驗證。
6. **首次部署沒有前一版可回退**。出錯先保持/停止入口與服務，不能為驗證而開放 URL。
   後續修復/移除同樣需要授權；程式回退不能代替 D1 還原。
7. 0001/0002 遠端 migration 仍為 **未執行**；未來需要單獨的 migration 授權、
   備份/回復條件與隔離驗收。Writer/Secrets/Cron 也必須各自通過前置條件。

## 本輪驗證範圍

新 focused tests 使用真正本地 Git clone/commit 建立隔離測試工作樹，不是模擬 Git
狀態；不改原工作樹。測試拒絕錯誤目標、side effects、髒 Git、變更中的 HEAD，
核對 bundle/checklist hashes、Node CLI 與 PowerShell。HTTP(S)/fetch 使用拒絕網路
preload，PATH 放置會留下標記的假 Wrangler；正負向測試不得觸發該標記。

執行 focused tests、typecheck、config/preflight、offline esbuild。
**不跑 `npm test` 全套**：它會套用本地 D1 migration 並寫入 fixture，與本輪禁止
migration/D1 寫入的嚴格範圍衝突。Phase 2E 的 46/46 僅是歷史結果，不當作本輪重跑。
Cloudflare、正式 Worker/D1、Premium/V2、會員與排程均不操作。

### 實際重跑結果

- 新部署準備 focused tests：41/41；既有 config/guard tests：9/9，合計 **50/50 pass**。
- Node typecheck、config validation、offline preflight、offline esbuild：pass。
- Linux Node CLI：pass；PowerShell 7.6.7 在 Linux 實際執行 ps1：pass。
  原生 Windows PowerShell 5.1 / Windows PowerShell 7：**未驗證**，不能以 Linux 結果代替。
- 乾淨隔離 Git checkout 可產生並核對計畫／bundle／清單 hash；staged/unstaged、
  untracked、錯誤分支、build 期間 HEAD 改變、未知 config 及 symlink 輸出均拒絕。
- 開發中真實 checkout 的 dirty 狀態回傳 `GIT_WORKTREE_NOT_CLEAN`、exit 2，
  `deploymentReady:false`、`remoteActions:[]`，沒有為了驗證放寬工作樹保護。
- 本輪沒有新官方取數、D1 migration/write、完整 Writer/restore 整合、Cloudflare API、
  deploy（含 dry-run deploy）、Secrets、OAuth、Cron 或 Premium/V2 操作。
