# Premium Locked Phase 2A — 本地 Fail-Closed 安全修復

日期：2026-10-19（Asia/Taipei）。唯一基線：`a4c2f91e4b4a656db2b9d9d6ee8ffc6f3085bf9b`。分支：`feature/premium-locked-fail-closed`。

## 範圍與部署身分

僅本地來源、測試及 GitHub 分支。未建立／更新／部署 Site，未操作正式 Secret、環境變數、D1、會員、Cron 或排程。未進入 Phase 2B。

`lib/deployment-identity.ts` 定義來源控制的 `premium-locked` 常數。公開或私有環境變數都不能將此 artifact 改為 Unlocked；改變身分需要修改來源並重新建置。hosting manifest 未改，仍指向舊 Locked；它不是新站部署授權或可直接使用的新站 manifest。

## 已修復

- `parseSiteMode` 僅解析精確 `locked`／`unlocked`，其他值為 `invalid`。Locked artifact 僅接受 `locked`；其餘設定一律 503 `SITE_MODE_CONFIGURATION_INVALID`。不 trim、不容忍大小寫、不預設 Unlocked。
- Worker 在服務路徑、Router、DB／背景工作之前檢查配置。首頁在配置異常時只顯示停用訊息。`/api/mode` 不再有 Unlocked 回傳分支。
- 22 個實際 API 路由均有 route-local `withLockedApi` 邊界；直接呼叫 handler 也受保護。新／未登錄 API 預設拒絕。
- 入站認證採唯讀 Session／角色／額度檢查，不執行 admin provisioning，不扣次、不 fetch。業務 handler 通過後才沿用原有登入、UUID provisioning、配額及交易 SQL。
- API 回應強制 private/no-store，避免原先 public cache 標頭跨會員使用。
- 一般會員不可透過 data-refresh 或全市場／法人刷新參數啟動管理性工作；內部 data-update／ETF job／MCP 入口要求 Admin。未建立新背景工作機制。

## API 權限盤點

| 分類 | 路徑 |
|---|---|
| 合法配置下的公開認證／模式入口 | `/api/member`、`/api/mode` |
| 會員／有效使用資格 | `/api/search`、`/api/data-status`、`/api/market-heatmap`、`/api/market-flow`、`/api/star-map` |
| 股票授權／同日已分析重讀 | `/api/stock`、`/api/intraday`、`/api/quote`、`/api/peer-pe`、`/api/stock-news`、`/api/stock-summary`、`/api/diagnostics`、`/api/institutional`；`/api/etf-flow`、`/api/institutional-anomaly` 無 symbol 時需有效使用資格 |
| Admin | `/api/consistency-audit`、`/api/admin/members`、`/api/admin/data-update`、`/api/admin/writer-diagnostics`；Worker `/api/data-refresh` |
| 管理性 GET 刷新升級為 Admin | `/api/market-heatmap?refresh=1`、`/api/market-flow?refresh=1`、`/api/institutional-anomaly?refresh=1` |
| 此 Locked artifact 不提供 | `/api/trusted-stock-data`（保留原 Source 驗證碼，不放寬為新站可呼叫） |
| 既有機器通道 | `/internal/trusted-market-snapshot`、`/internal/premium-data-export` 仍經原有簽章檢查；設定異常先拒絕 |
| 內部操作入口 | `/internal/data-update`、`/internal/etf-backfill`、`/mcp` 要求 Admin；尚未驗收任何無人排程授權方式 |

## 本地驗收證據

測試只用合成 `*.synthetic.invalid` 帳號、Node SQLite `:memory:` 與既有 migration。HTTP fetch 在安全測試中替換為會拒絕且計數的函式，Worker router／圖片 adapter 只使用明確標示的測試替身。所有 API 真正匯出 handler 都逐一執行匿名及無效模式拒絕。這不是真實 D1、正式網路、發布或會員驗收。

```sh
node --test tests/locked-fail-closed.test.mjs tests/locked-worker-boundary.test.mjs tests/locked-home-boundary.test.mjs tests/premium-admin.test.mjs tests/premium-shared-60m-display.test.mjs tests/premium-v28.test.mjs tests/cdp-hour-summary.test.mjs
node node_modules/typescript/bin/tsc --noEmit --incremental false
npm run build
```

- 安全與精簡回歸：74 項通過，0 失敗。包含缺值／空值／錯字／大小寫／空白／unlocked、匿名、偽造／過期 Session、零額度、一般會員 Admin、偽造 Header、跨站修改拒絕、既有 UUID provisioning、同股票同交易日併發重複只扣一次、單一剩餘額度多股票併發僅一個成功。
- 設定拒絕測試以會立即報錯的 DB binding 確認零 prepare；認證／權限拒絕檢查 SQLite `total_changes()` 不變、fetch／Router／waitUntil 計數不增加。零額度重讀已授權股票日期仍可通過。
- Typecheck：整體仍有基線既存錯誤，不能宣稱乾淨通過；以相同 `--incremental false` 對照原 v20，個別結果見下方最終記錄。
- Production build：本地通過；未發佈。
- 程式審查：逐項比對 migration、Schema、Source Site ID／URL／簽章／dispatch 驗證、Fugle／Yahoo normalizer、MA／CDP／共振計算與 UI，皆未修改。

## 保留與限制

- 原有密碼雜湊、Session Cookie、7 日效期、5 次額度、同會員股票交易日唯一鍵及 D1 batch SQL 保留。既有管理員 UUID 程序只在正式業務認證通過後使用，未合入 Unlocked Email bootstrap。
- 認證及拒絕測試的零寫入，不代表允許的登入、驗證信、管理員初始化、分析成功等業務沒有原有預期寫入。
- 多請求併發測試使用本地 SQLite 原子 batch；不代表遠端 D1 延遲、故障或多 Worker 競爭已驗收。
- 現有 snapshot 會在授權後續讀取／更新；此階段不改日期、來源、快取資料、技術公式或資料完整性規則。
- Worker 與路由雙邊界可能重複唯讀認證；尚未量測正式延遲，優先保持可審查的保護，不以不可信客戶端 Header 跳過檢查。
- Source reader 仍綁定舊 Locked ID；跨 Site D1／會員資料重用、Session 換網域、Sites Unauthorized／RBAC、正式備份與回復，均是未解決的下一階段依賴。
- 不可直接將此分支部署至 Unlocked，也不可將其當作新 Site 部署批准。新站建立、獨立測試儲存、受保護通道授權與正式切換，全部等待另行批准。
- 舊版 `tests/v2-membership.test.mjs` 含已過時的 Email-admin／extend 行為，本輪未用該套件作為新授權模型的通過依據。

## 完整變更檔案

- `app/api/admin/data-update/route.ts`
- `app/api/admin/members/route.ts`
- `app/api/admin/writer-diagnostics/route.ts`
- `app/api/consistency-audit/route.ts`
- `app/api/data-status/route.ts`
- `app/api/diagnostics/route.ts`
- `app/api/etf-flow/route.ts`
- `app/api/institutional-anomaly/route.ts`
- `app/api/institutional/route.ts`
- `app/api/intraday/route.ts`
- `app/api/market-flow/route.ts`
- `app/api/market-heatmap/route.ts`
- `app/api/member/route.ts`
- `app/api/mode/route.ts`
- `app/api/peer-pe/route.ts`
- `app/api/quote/route.ts`
- `app/api/search/route.ts`
- `app/api/star-map/route.ts`
- `app/api/stock-news/route.ts`
- `app/api/stock-summary/route.ts`
- `app/api/stock/route.ts`
- `app/api/trusted-stock-data/route.ts`
- `app/page.tsx`
- `docs/premium-locked-fail-closed-phase2a.md`
- `lib/deployment-identity.ts`
- `lib/locked-request-access.ts`
- `lib/membership.ts`
- `lib/site-mode.ts`
- `tests/locked-fail-closed.test.mjs`
- `tests/locked-home-boundary.test.mjs`
- `tests/locked-worker-boundary.test.mjs`
- `tests/v2-runtime.mjs`
- `worker/index.ts`

## 最終 Typecheck 對照

兩個 checkout 以 `--noEmit --incremental false` 真正重新執行：v20 基線 145 個診斷，此分支 145 個；去除行號位移後診斷完全一致，新增 0。整體 Typecheck 仍未通過。
