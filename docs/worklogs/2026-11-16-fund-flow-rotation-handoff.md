# Stock Lens 資金流向與板塊輪動修復交接紀錄

交接日期：2026-11-16（Asia/Taipei）。預定接手的 Codex 工作區／對話：「編修 stock-lens 10/6」。

本紀錄供原對話封存後接續維護，整理需求、實作決策、驗證證據、發布版本及未完成驗收；並非逐字對話匯出。紀錄已存入專案 repository，但沒有透過工具直接注入另一個 Codex 對話，也未代替使用者封存對話。

## 紀錄時點及後續遠端異動

本文的產品實作、驗證與上線狀態截於本對話完成的 `619bc1efbc89a31d4576f693303573c772d39605`，不是遠端目前所有後續工作的最新驗收報告。

本次保存交接文件前，已觀察到遠端另有後續提交 `31696f2dedd99e97164933c960d11f88eae5bd7e`，提交標題為「Render fund flow progressively, preserve cached charts on failed shards and retry bounded six-shard batches」。它修改了 loader、Reader、分批選項、fallback、相關測試及工作流程。接手者應先讀該提交及後續 diff，核對完整原子快取與漸進呈現等行為的最新決策；本文不代表那些後續修改已由本對話驗收，也不要求回退它們。本次交接只在最新遠端樹新增此文件，不覆寫後續程式。

## 接手時先確認

- Repository：`jacky450710/stock-lens`（private）。本次產品與部署工作使用 `deploy/pages`；不要直接以較舊的 `main`、根目錄 README 或 v46 checkpoint 當作現行上線版本。
- GitHub 產品修復提交：`52beb4f0b2ae435a44bb0d1a93d1824eab8a916d`。
- GitHub 發布測試修正提交：`619bc1efbc89a31d4576f693303573c772d39605`。它也是本次確認成功的兩個 Pages 部署之來源版本。本交接文件是後續純文件變更，不代表重新部署產品。
- 無鎖版程式：`web/source`；會員鎖版程式：`web/locked`。兩者的 `AGENTS.md` 與 `docs/dual-site-shared-files.json` 是發布及同步依據。
- 本次執行環境的本機 checkout：`/workspace/stock-lens`、`/workspace/sites/source`、`/workspace/sites/locked`。這些是本次環境路徑，不保證另一個 Codex 工作區有相同檔案。
- 接手工作區若有尚未提交的修改，先檢查並保留，勿用 hard reset 覆蓋；先 fetch 遠端，再閱讀本文件與對應提交。

## 原始需求

1. 修復板塊成分股出現「價格待齊／0/5 日」及資金星圖「全部 0」：今日、資金流向、排行榜應共用完整行情及 121 個法人分片的 IndexedDB 快取。
2. 全面擴充 65 個板塊，各有 5～15 檔成分；買超由大到小、賣超最負排第一、漲跌幅由高到低。
3. 20 日回放鎖定追蹤池，移除每日碰撞／格線排位，使用連續淨額與動能座標、requestAnimationFrame 插值及過去 3～5 日軌跡。
4. 同步發布無鎖版及 Locked，並推送 GitHub `deploy/pages`。

## 查證發現與處理過程

### 完整資料與原子發布

本次工作區起初沒有專案檔案，先找到已授權的私有 GitHub repository，再取回 `deploy/pages` 及兩個既有 Sites 的來源。未新增網站、未更換網站身分或受眾。

線上唯讀下載共 16 個 API 批次，覆蓋 121 個 institutional 分片。實際來源當時有 **1,950 檔行情、1,945 檔可解析法人歷史**，不是需求描述中固定的 1,944 檔。行情與法人歷史數量不應被假定永遠相同；不可將缺日補成零。

台積電 2330、聯電 2303、奇鋐 3017、高力 8996 均有真實行情及法人歷史；問題包含前端未下載完成便發布部分 stocks，且舊 IndexedDB 有效性檢查不足。這些證據支持本次修復方向，並不表示所有空值在任何日期都必然是前端問題。

改為：

- 下載中的 generation 暫存在內部 staging；公開 store 只更新進度，直到全部分片到齊才一次替換 snapshot、stocks、analytics。
- 共用同一個模組級 store、pending promise 與 IndexedDB 記錄；多個頁面／消費者不重複下載同一批資料。此共用是各網站同 origin 內的共用，並非跨網域共用瀏覽器 IndexedDB。
- 快取 revision 更新為 `nas-analytics-2`；驗證完整 quoteCount、shardCount、loaded/total 等欄位，舊的不完整格式不再直接重用。
- 保留先前完整 generation，更新失敗時不以半套資料取代；讀取批次有界重試三次，授權拒絕及 generation 409 另行處理。
- 區分整個分片讀取失敗與單一股票來源問題；不把缺資料轉成 0，不偽造價格或補滿天數。
- 下載完成後依完整 stocks 重新聚合板塊，避免累積部分頁面產生的呈現狀態。
- Source API 與資金流向轉接保留最多 40 日歷史，供 20 日回放的動能暖機與尾跡使用；來源較短時仍保留實際覆蓋率。

### 65 個板塊與排序

原程式除了 31 個明列研究籃子，還會從分類表動態衍生單檔板塊。改為明確的 65 個研究定義，成分各有 5～15 檔，避免分類表再偷偷生成單檔籃子。

ASIC／矽智財、無晶圓廠 SoC 等已擴充；包含需求列出的世芯、創意、智原、力旺、M31、晶心科、立積，以及聯發科、聯詠、瑞昱、信驊、群聯、義隆等。檢查真實市場資料時剔換了不在現行資料內的代碼，並處理一檔近期不足五日的成分。

狹窄題材不足五家純業務公司時，納入相鄰供應鏈，並在 description 明列研究範圍；例如貨櫃含港埠物流、CCL 含上游玻纖、滑軌含線性傳動。這些不是五家都從事相同純業務的聲明；後續不可把研究籃子改稱官方產業分類，也不能跨重疊板塊加總為全市場資金。

沿用並驗證 `sortSectorMembers` 的 signed amount／sell／change 排序：淨買超大者優先，淨賣超最負者優先，漲跌幅由高到低，null 不冒充零。

### 連續回放與尾跡

- 兩處圖表皆移除每日碰撞求解、格線分配或鄰居依賴的位置偏移；相同數值在相同尺度下保持相同座標。
- 今日回放依整個期間的規模選擇固定 cohort；播放中凍結 frames，避免背景更新改換追蹤對象。
- 資金星圖播放開始時鎖住已選的可見板塊池，凍結回放資料，使用整段資料的固定尺規。
- `useRotationMotion` 在 rAF 中計算相鄰目標的線性插值；手動切換則使用臨界阻尼響應曲線，並保留 reduced-motion 支援與取消 animation frame 的清理。
- 預設顯示最近五日漸層連線及歷史圓點，尾端跟隨正在插值的泡泡；避免 CSS 的 transform 過渡再次延遲 rAF 座標。
- 本次採固定池，沒有額外實作「連續五日歸零後自動淡出換入」機制；固定池本身不在播放途中輪換。
- 連續資料座標可能重疊；不可為追求每一天不重疊而重新引入每日排位。尚未量測實際手機幀率。

## 關鍵變更檔案

以下共用前端／模型檔案在 `web/source`、`web/locked` 均同步：

- `lib/nas-analytics-client.ts`、`lib/nas-analytics-disk.ts`
- `lib/fund-sector-registry.ts`、`lib/fund-sector-model.ts`
- `lib/fund-bubble-layout.ts`、`lib/rotation-playback-layout.ts`
- `lib/nas-fund-flow.ts`、`lib/today-dashboard-model.ts`
- `components/stock/fund-flow-map.tsx`
- `components/stock/sector-rotation-playback.tsx`
- `components/stock/use-rotation-motion.ts`
- `components/stock/sector-flow.css`
- 新增 `tests/fund-flow-complete-replay.test.mjs` 及 GitHub 版本所需的 `tests/load-ts.mjs`

Source 唯讀端另更新 `web/source/lib/nas-dashboard-source.ts`，提供 quoteCount 與 40 日歷史；未將它複製進 Locked。鎖版仍透過既有驗證及簽章 Reader 取得資料。

發布流程另調整：

- `.github/workflows/pages-source-runtime.yml`：加入本次完整快取與回放回歸測試。
- `cloudflare-pages/admin-ui-smoke.mjs`：舊測試在前一筆操作的 readback 尚未完成時，過早點擊 disabled 的 refresh。修為每次先等按鈕 enabled，再測試 401／403／503；未刪除原本斷言或降低安全檢查。
- Sites 原有相關測試隨新規格更新；舊的「稀疏板塊不可擴充」及「相同座標仍必須不重疊」斷言不再適用本次需求。

## 驗證證據及界線

### 已完成

- 對當時真實線上資料核對：generation `20261116T173249173831`、1,950 檔行情、121 分片、1,945 檔法人歷史。
- **65 個板塊、408 筆成分映射**的價格、漲跌幅及最近五日法人金額檢查：缺漏 0。408 是跨板塊成分映射筆數，不是 408 檔互不重複股票。
- 金額是法人淨股數乘最近可用收盤價的估算，資金流向模型再換算為億元；不能稱為實際逐筆成交資金。
- 驗證三種排序、121 分片發布前不暴露部分 snapshot、多消費者共用 promise、錯誤更新保留完整資料、快取完整性、跨軸及 60 個插值子影格的端點與連續性。
- Source／Locked 的正式建置均成功。
- Sites 共用 189 檔與 9 項鎖版安全邊界一致；GitHub／Pages 版本的共用清單為 195 檔，9 項安全邊界亦通過。
- Source Worker／Reader 隔離測試 10 項通過；GitHub Gateway／Reader 安全測試 52 項通過。Locked 的簽章 Reader 與雙站整合測試通過。
- 正式 Sites Source API 讀回 1,950 檔行情、121 分片索引及 40 日歷史；正式 Locked 匿名讀取回覆 `LOGIN_REQUIRED`。
- 正式 Pages Source 的 runtime identity、revision、首頁及資產、mode、121 分片索引、1,950 檔熱力圖、R2 freshness 檢查通過。
- 正式 Pages Locked 登入入口與資產可讀，匿名 mode 為 unauthorized；沿資產 import 追蹤到登入後的分割 JS，確認包含完整快取與尾跡修復程式。

### 尚未完成或不可宣稱

- 沒有在真實手機測量 60fps；插值單元測試不是手機效能驗收。
- 沒有用真實正式會員帳號完成資金流向／回放端到端操作；隔離會員測試和匿名拒絕測試不代表真實會員驗收。
- 全域 `tsc --noEmit` 存在既有 Cloudflare 型別、其他元件等錯誤，不能宣稱全專案型別檢查無錯；本次修改檔案未在該次輸出中出現型別錯誤，正式 build 成功。
- GitHub Actions run `43851973698` 整體仍為 failure：成功部署及通過上述 R2 檢查後，額外 15 分 K 檢查取得 `MINUTE_READ_2330_15:YAHOO_INTRADAY_HTTP_429`。這是 Yahoo 限流，沒有以假 K 棒或刪除檢查掩蓋。
- 該 run 的 `locked-readiness` 因依賴 Source 驗證而 skipped；不能把它寫成通過。不過兩個 Cloudflare Pages deployment check 都已獨立回報 success，且已唯讀檢查公開 Locked 入口與資產。
- 股票資料與覆蓋率是當時 generation 的驗證結果，不是未來停牌、上市異動或上游中斷時永遠 100% 的保證。

## 上線版本

| 版本 | 完整網址 | 本次發布來源 |
| --- | --- | --- |
| Sites 無鎖版 v112 | https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/ | `eb35302be1d5883076f530f751766e58c5e37156` |
| Sites Locked v63 | https://stock-lens-deployment-probe.jacky-peggy-6679.chatgpt.site/ | `8c3311110aad302a9710f3123f1b37fca67f5d71` |
| Pages 無鎖版 | https://stock-lens-unlocked-jacky.pages.dev/ | `619bc1efbc89a31d4576f693303573c772d39605` |
| Pages Locked | https://stock-lens-locked-jacky.pages.dev/ | `619bc1efbc89a31d4576f693303573c772d39605` |

Sites 專案 ID：

- Source：`appgprj_6ac7d3e5dd448191a733e606cae4b7b2`。
- Locked：`appgprj_6ad569d4c89c8191a573bd4568f3bcda`；名稱 Deployment Probe 是現行會員前端，不要依舊名稱另選錯站。

發布成功的證據：

- Sites Source deployment：`appgdep_6afade0a544881919dff7fd80faff509`，succeeded。
- Sites Locked deployment：`appgdep_6afade97b77c8191acc5e9fd0ad8083c`，succeeded。
- Pages Source deployment：`e170fdf2-33a5-418f-b455-e21eab04c8d4`，GitHub check success。
- Pages Locked deployment：`65b56351-ca7b-4f4e-b554-1fbf4dea661c`，GitHub check success。
- CI 詳情：https://github.com/jacky450710/stock-lens/actions/runs/43851973698

Sites 以精確推送的各站來源建置及封裝，Source 先於 Locked 發布。有效 archive 根目錄包含 `.openai/hosting.json` 與 `dist/server/index.js` 等產物；第一次僅封裝 dist 內容、缺少 `dist/` 路徑前綴的 archive 被拒絕，已修正後重新保存，兩站才成功發布。不要把只有 `dist/client` 的靜態包當成完整應用。

## 接手重現與後續工作

先取得目前 `deploy/pages` 的本文件；不要依賴本次 `/tmp/sl-*` 測試檔或暫存下載。這些不是跨工作區的持久儲存，且本文件不含任何 token、R2 金鑰、會員密碼或 production session。

在已安裝鎖定相依套件的 `web/source` 中，可先執行：

```bash
node --test tests/fund-flow-complete-replay.test.mjs
node scripts/verify-dual-site-parity.mjs ../locked
```

以上為本次工作涉及的測試入口；後續提交已調整部分測試，應以接手時最新程式與測試契約為準。上述回歸預設使用隔離資料，不等同重新抓取實際市場資料。可選的 `STOCK_LENS_LIVE_BATCH_DIR` 必須指向接手者自行取得並核對 generation 的完整 API 批次資料。不要把前次不存在的暫存路徑當作新驗證。

在 Sites 完整 checkout 中的既有相關測試，還包括 `nas-analytics`、`nas-analytics-disk`、`nas-dashboard-batch`、`nas-analysis-compatibility`、`nas-fund-flow-date`、`rotation-playback-layout`、`fund-sector-v82`；Locked 則有 `locked-v2-market-reader`、`dual-nas-reader-integration`、`dashboard-reader-options`。雙站整合測試要把 `STOCK_LENS_SOURCE_CHECKOUT` 設為真正 Source checkout，避免舊預設路徑造成假失敗。部分安全隔離測試需要測試用 `@electric-sql/pglite`，本次以暫存安裝使用，未加入產品依賴。

建議接續優先序：

1. 用真實手機與正式授權會員驗證三個頁面切換、晶圓代工／散熱／ASIC／SoC 抽屜及 20 日回放，確認不再出現部分下載導致的空星圖或 0/5 日。
2. 在 1x、2x、暫停、拖曳日期及背景資料更新情境量測幀率，檢查持續追蹤與尾跡；對重疊問題採可讀性改善，不要重新引入每日格線排位。
3. Yahoo 限流解除後重跑分 K 額外驗證；如要調整重試政策，保留資料真實性，不把限流視為成功。
4. 日後公司停牌或上市異動時，以來源證據更新板塊代表性及供應鏈說明，勿為滿足檔數而加入無關公司。

## 必須保留的安全及部署邊界

所有後續產品變更維持雙版本同步，Source Reader 向後相容新增先部署再更新 Locked。保留 LockedGate、網站身分 fail-closed、session／entitlement、HMAC、quota／idempotency 與既有會員 Gateway。勿將 Source 的 worker、准入程式、站點身分、DB binding 或金鑰覆蓋 Locked。R2 私有憑證只留在 Source，Locked 使用已簽章 Reader。

本次未修改會員正式資料、會員 DB、migration、Writer 或背景排程；接手者不可因本文件而推定獲准進行這些操作。再次發布前依各站 `AGENTS.md` 核對權限及同步清單。
