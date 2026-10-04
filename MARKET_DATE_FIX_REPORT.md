# Stock Lens v46 + Market Date Fix

## 基準與範圍

基準 commit：`a61b5dd7f5ff87b1a614068018e8ea1932c7273d`。
正式 v46 來源是該 commit 的 `checkpoints/stock-lens-sites-v46-source.tar.gz`；
原 Site 來源 commit 為 `ebaac4dbe5c511af876230cdd4e7b8133b601f27`。
完整修正版恢復於 `sites-source/`。此目錄才是 production build／匯入來源；
根目錄的 Next.js 程式是另一份較舊歷史，不應用它覆蓋 v46。

本次依原對話的 Market Date Fix 規格重新實作，並多驗證一項強制刷新清除同日舊歷史的案例。
UI、分類、技術分析、會員與登入功能未重新設計。未 Deploy／Publish，未建立、修改或操作任何 Site。

## Root causes

- 市場與熱力圖 API 無限期沿用 D1 快照，記憶體失效後仍拿回同一份舊資料。
- 熱力圖強制刷新只轉換舊市場快照，且以轉換時間冒充官方 checkedAt。
- TWSE 行情解析使用 requestedDate，T86 又允許缺失日期以 request date 替代。
- TWSE 行情／法人分別尋找最新日，TPEx 最新 OpenAPI 無同日完整性驗證。
- localStorage／歷史合併覆蓋行情日期與 checkedAt，刷新後仍可能沿用舊 replay。
- 原有候選日只查 12 日，沒有明確排除週末與台股收盤前的今天。

這些是原始碼與測試可重現的問題；未查正式 D1 與伺服器日誌，因此不將特定上游故障
斷言為原網站 2026-09-30 畫面停留的唯一原因。

## 修改檔案

以下相對 `sites-source/`：

- `lib/latest-trading-day.ts`：Asia/Taipei、週末／收盤前排除、官方資料確認、五分鐘快照效期。
- `lib/market-daily.ts`：TWSE 回應日期／stat 驗證；TPEx 歷史收盤報表與分頁完整性解析。
- `lib/market-flow-view.ts`（新增）：歷史分析合併時保護摘要 rows 與全部日期／檢查時間。
- `app/api/market-flow/route.ts`：四種官方資料同日完整後才能寫有效快照，成功持久化後才更新記憶體。
- `app/api/market-heatmap/route.ts`：直接強制刷新也更新官方來源，checkedAt 沿用官方檢查時間。
- `components/stock/market-hub.tsx`：來源先更新再建熱力圖、安全合併、強制刷新丟棄舊歷史、可見頁面定時檢查。
- `tests/market-freshness.test.mjs`（新增）：16 項日期、API、快取、失敗、歷史合併與實際前端 saveSummary 測試。
- `tests/market-daily.test.mjs`：補齊舊 fixture 的官方日期與狀態。
- `lib/market-source-proxy.ts`、`.env.example`：只為無 token 匯出要求，將原硬寫的公開 proxy key 移至
  `MARKET_SOURCE_PROXY_ANON_KEY` 環境變數；備援请求使用 no-store。未改正式環境設定。
- `.gitignore`：排除快取與 TypeScript 產物。

根目錄：`.gitignore`、`tsconfig.json`（排除獨立 sites-source 的舊 Next.js 型別檢查）、
`checkpoints/README.md`、本報告。

## 日期與資料一致性

以 `Asia/Taipei` 建立最近 35 個日曆日的候選日，排除週六、週日與台北 13:30 前的今天。
13:30 是下限，不是資料發布保證；平日不自動視為交易日。
休市日、臨時停市與未完整發布日由官方指定日期回應判定，回退到確實已取得完整資料的一日。

TWSE 使用 MI_INDEX 每日收盤與 T86 法人；T86 保留原有 proxy 備援。
TPEx 優先使用 `tpex_mainboard_daily_close_quotes` 與 `tpex_3insti_daily_trading` 最新 OpenAPI；
日期落差時查官方 `afterTrading/dailyQuotes` 與 `insti/dailyTrade` 指定日期報表。

四份資料的官方實際日期必須同日；檢查成功狀態、至少超過 100 筆可解析資料、證券代號不重複、
有效價格覆蓋，以及 TPEx 歷史收盤表 totalCount 一致。
不以 requestedDate 或系統日期填補 missing／mismatched date。

五分鐘效期由官方 checkedAt 決定，不使用 DB 重寫或轉換時間。舊版未驗證快照不被視為新鮮。
HTTP no-store；直接刷新 market-flow／heatmap 均可重新抓官方來源。
UI 在成功更新 flow 後才重建 heatmap，以 derived=1 避免重複上游請求。
強制刷新清除舊 history，即使同日也不沿用；不同交易日絕不合併 rows 與歷史。
當頁面可見，每五分鐘與回到前景重新檢查。

抓取失敗或日期不符時，API 回傳錯誤，不寫 D1 與記憶體有效快照；前端保留原資料並提示失敗。
沒有官方證據就不推進資料日期。股票目錄與分類 static JSON 不作為交易日證據。
查找採 45 秒候選日檢查預算；單次請求另有既有 timeout，正在執行的一次抓取可能超過預算，
之後停止繼續回查。超出預算或 35 日範圍時維持失敗／舊資料，不猜測。

## 驗證結果

在兩份來源使用同一份 lock file 安裝的相依套件，以原始 v46 解開的獨立目錄作對照。

- Market Date Fix 相關：21/21 通過（先前 20 項目的，加一項強制刷新清除同日 history）。
- 新版本完整測試：155 項，147 通過、8 失敗。
- 原 v46 完整測試：139 項，131 通過、相同 8 項失敗；無新增失敗案例。
- 原版及新版 production build：均成功。
- v46 TypeScript：原版與新版診斷逐行相同，無新增錯誤。
- 根目錄舊 Next.js `npm run typecheck`：通過。

原有 8 項失敗為三項法人期間計算、交易計畫、產業分類、membership 模組載入、
Node 不支援直接載入 cloudflare: worker，以及 CSS utility 預期不符。
原有型別問題為 Cloudflare／Deno 型別與 live-price／anomaly snapshot nullable 值，未擴大修復。

重現指令（從 `sites-source/`）：

```sh
npm ci
node --test tests/market-freshness.test.mjs tests/market-daily.test.mjs tests/refresh-pipeline.test.mjs
node_modules/.bin/vinext build
node --test tests/*.test.mjs
node_modules/.bin/tsc --noEmit
```

## 官方來源唯讀實查

TWSE MI_INDEX 與 T86：`stat=OK`，`date=20261002`，解析日期皆為 2026-10-02。
行情 1,251 筆，法人 17,842 筆（ALL 包含非普通股；原有 UI 篩選不變）。
TPEx：本環境 proxy 回應 CONNECT 403，未繞過政策或改環境設定。
因此 TPEx 最新／歷史實際端點仍需於可連線測試環境驗證；本次以 fixtures 與真實 API route 的
整合測試覆蓋同日、日期落差、部分報表、分頁、失敗與回退情境。

## Git、patch、ZIP 與 secrets

程式與本報告在完成上述驗證後立即以 `Stock Lens v46 + Market Date Fix` commit 保存。
patch 在 commit 完成後由 `git diff --binary a61b5dd <新 commit>` 產生，包含基準到新 commit 的完整差異。
patch 是 commit 的衍生 artifact，不放進它所描述的 commit，避免自我參照。
ZIP 從新 commit 的已追蹤檔案建立，另加 patch 與 commit/version manifest。
ZIP 保留完整 `sites-source/`、package/lock、設定、測試、報告與必要專案檔案；匯入／建置根為 sites-source。

ZIP 排除 node_modules、.git、build/cache/temp、實際 .env、credentials。
原始 v46 壓縮 checkpoint 內含原硬寫公開 JWT，故不複製它進 ZIP；保留 checkpoint 說明、
基準 SHA、來源版本及 archive SHA256（列於 ZIP version manifest）。完整修正版原始碼已直接納入 ZIP。
不包含資料庫內容、正式 credentials 或會員資料。

打包前後檢查 JWT、私鑰、常見 API／cloud token、帶密碼 URL、credential assignment、
不允許的 credential／環境檔名。沒有將真實值寫入 .env.example。
匯入後若需要舊 proxy 備援，須自行以合法配置設定 `MARKET_SOURCE_PROXY_ANON_KEY`；
ZIP 不自動沿用既有 Site credentials、會員／資料庫或環境設定。

未 Deploy／Publish，未建立或修改任何 ChatGPT Site。


## Runtime pipeline 修正（以 8ea5d912e46b3d9e9bf9e4364c950fdf9aeb5e40 為基準）

### 共同 root cause 與限制

正式 Site 的失敗現象由使用者提供；本次不呼叫或操作 Site。
可重現的阻斷點為：四個來源的全成功條件使 TPEx 失敗連带丟棄已驗證 TWSE；
公司 metadata 失敗又因 twCm.has 過濾把真實行情刪除；空 D1 沒有星圖／評分歷史初始化入口。
市場行情不是瀏覽器直連，所以不應以 CORS 解釋 server fetch 失敗。
原 headers 給 TPEx 使用 TWSE Referer；缺少 dated／latest／官方代理的統一備援與錯誤細節。
TPEx 在正式 runtime 的確切 TLS／WAF／HTTP 原因尚無可讀日誌，本次不宣稱已證實某項源站限制。

### 實際修正

- 新增 official-market-source：正確 Referer、6 秒逾時、官方指定日 → 官方最新 OpenAPI →
  現有官方代理架構；每一備援也必須驗證實際日期，不拿 fallback request date 冒充資料日期。
- 每市場獨立驗證同日價格與法人資料。缺少的市場整份排除，marketCoverage／warnings／
  sourceDiagnostics 明示；不混入其他日期、不填假值，不以 partial 結果宣稱兩市場完整。
  TWSE／TPEx 同日成功時仍合併該真實同日資料。
- 公司分類 metadata 非成交資料必要條件；官方報表本身的名稱與股號可建立有效 snapshot。
- T86 使用 ALLBUT0999，避免 ALL 的大量非一般股票資料在歷史初始化時消耗 runtime 記憶體。
- 每個官方交易日存入現有 D1 snapshot 表，首次摘要從空 DB 自行建立。
- 歷史每次最多新抓四個候選日，保存 cursor 與已確認日期，前端最多八輪自動續建到 21 日。
  每日 close／volume／turnover 來自該日行情，不再借最新價格填歷史。
- 既有星圖 API 與異常排行榜 API 缺資料時也會啟動歷史建置，星圖未完成回傳 202 BUILDING。
  星圖快取有到期判定，初始化完成後保持原有完整星圖格式。
- 排行榜重用原 canonical 與 anomaly scoring，不依賴逐股 FinMind backfill 或預先開啟股票。
  歷史不足保留 unavailable 狀態，不編造分數；無符合異常條件的股票也不製造訊號。
- 前端顯示缺市場 warning，並在歷史完成後使排行榜客戶端 cache 失效。
- 原 stock-source handler 加入官方 TPEx 價格／公司資料 kinds；支援 MARKET_SOURCE_PROXY_URL，
  沿用 MARKET_SOURCE_PROXY_ANON_KEY。不新建另一套代理，不改任何正式設定。
- 為無 key 匯出要求，supabase-client 的舊公開 publishable key 改用既有環境變數，不影響 unlocked accessToken。

### 測試

新增 market-bootstrap.test.mjs：7/7 通過，涵蓋空 D1＋TPEx 403 的首頁與熱力圖、
日期錯配排除、官方代理恢復兩市場與 headers、分批 21 日歷史及真實歷史價格、
星圖與排行榜直接冷啟動、來源全失敗不覆寫舊快照。
本輪完整測試執行一次：160 項，152 通過、8 項原有失敗；
之後補上兩項直接 API 冷啟動測試並以新增測試集合驗證 7/7，未重跑無關既有項目。
production build 成功。型別檢查只保留既有 Cloudflare／Deno 與 nullable 問題，沒有新增 pipeline 型別錯誤。
原 Market Date tests 僅調整受新需求影響的預期：來源單市場失敗改為 200、明示 partial、拒絕錯日市場；
全來源失敗仍是 503。其餘日期／刷新／真實性限制保持不變。

### 保存與剩餘 blocker

程式、測試與報告保存為新 Git commit；market-pipeline-fix.patch 為 8ea5d912 到該 commit 的完整差異。
完整 patch 含移除舊公開 key 的 diff 行，因此只在私有 GitHub 另行提供；ZIP 排除這些 credential-bearing
patch artifacts，保留完整新 source、package/lock、測試、報告、version manifest。
沒有重新打包 node_modules、build／cache／.git 或實際 .env。

Blocker：若 Site runtime 確實不能直連 TPEx，必須有已部署、支援 tpex-prices／tpex-institutional 的
官方來源代理及正確 key。現有 proxy 的 institution kind 原已存在，新增 prices kind 需要代理更新。
本次提供該 handler 修正，但沒有部署它或調整 key，也無法在禁止操作 Site 的條件下驗證線上已恢复。
TPEx 缺失期間僅提供已確認的 TWSE，明確警示，並非宣稱 TWSE/TPEx 全部目標完成。
沒有 Deploy／Publish，沒有建立、修改或操作任何 Site。
