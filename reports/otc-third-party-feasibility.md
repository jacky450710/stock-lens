# OTC 第三方 Provider 可行性評估

查核日：2026-10-25。範圍僅研究；沒有購買、申請帳號、聯繫供應商、讀取金鑰、變更 Secret、D1 或發布網站。

## 決策

**盤後全市場行情、歷史 K 與法人，優先進行 FinMind 商用授權確認；EODHD 作次選；富邦暫不列為可直接接入 Sites 的來源。** 這是有條件的技術推薦，不代表任何來源已獲授權或正式連線成功。

FinMind 同時具備日收、還原價及法人的文件契約，現有程式也有有限接線，修改範圍較小。但其商用方案不等於允許原始資料轉發，必須先釐清自家 Source → HMAC Reader → Locked／Unlocked 的實際用途。富邦的功能完整，但登入、SDK 執行環境及對第三人展示的條款，使它不是只加一個 API Key 就可上線的方案。

固定架構不變：供應商／官方 HTTP → **既有 Source Sites 後端** → 驗證與短期快取 → 既有共用 Reader → 兩站。只替換被批准的資料取得邊界；不引入更新服務、資料庫或前端金鑰。

## 證據與狀態邊界

- 程式基準：Source `e1506f6a71179a7a1a473398d1962cc0629b3afe`；Locked `3235e48c5e12fefa2e03596702cccee5aa411d12`。包含尚未部署的 PR #60／#61 候選，不以候選 HEAD 冒充 Runtime。
- 本輪讀取官方文件及公開專案原始碼；**沒有對三家供應商執行已認證的行情 API 測試**。
- 三家 **Sites 原生 HTTP、最新實際交易日、全市場覆蓋率、延遲、樣本價格均為 NOT_TESTED**。網站文件可開啟不等於行情 API 從 Sites 可達。
- 執行器網路政策沒有放行三家資料 API；此限制不證明 Sites 後端不能連線。本輪亦未新增 Sites 診斷或部署。
- `AVAILABLE` 只用於文件已確認的能力；上線資格另標 `LICENSE_PENDING`，不合併成「可用」。

## A. EODHD

### 能力與缺口

官方 [TWO 市場目錄](https://eodhd.com/exchange/TWO)列出 Taiwan OTC；不能將目錄所有商品數當作有效上櫃普通股數。須先以當日官方母體排除 ETF、債券、停牌及非普通股，再核對供應商名單。

文件提供 `/api/eod-bulk-last-day/TWO` 按市場、日期取得批次 EOD；以 `/api/exchange-symbol-list/TWO` 核對商品身分，單檔歷史使用 `/api/eod/{symbol}.TWO`。這些是文件衍生的候選請求，**並未實際測試 TWO 批次資料**。不得以其他市場範例推定 TWO 更新時間或覆蓋率。

[Bulk 文件](https://eodhd.com/financial-apis/bulk-api-eod-splits-dividends)的全市場 EOD 包含 OHLC、volume、adjusted_close 等；不能假設全市場預設有 `prev_close/change/change_p`，文件限定這些欄位與 `symbols` 選項有關。成交金額不能用 close × volume 代替，若沒有真實成交值，熱力圖面積需求仍不滿足。

[歷史資料規格](https://eodhd.com/financial-apis/api-for-historical-data-and-volumes)區分 raw OHLC、含股利與分割調整的 adjusted_close，以及分割調整的 volume。只有 adjusted_close 不等於完整還原 OHLC；其 volume 也不能直接視為 Stock Lens 所需的原始成交股數。歷史調整會隨新公司行動重算，須帶明確基準、事件來源及版本，不能只接新尾端。此口徑是接入現有還原 K 驗證的主要成本。

### 費用與授權

[公開個人價格](https://eodhd.com/pricing)：EOD All-World US$19.99／月或 US$199／年，列示付費方案每日 100,000 calls、每分鐘 1,000 requests。全市場 Bulk 一次通常計 100 calls，指定 symbols 額外計數；免費方案不含 Bulk。**這不是 Stock Lens 商用報價。** [商用條款](https://eodhd.com/financial-apis/commercial-vs-personal-license-use)要求另行洽談。

網站另有非交易所直供及價格準確性免責聲明；須取得 TWO 實際上游、交易所授權鏈、公開與付費會員展示、快取與歷史保存的書面確認，不能標成「TPEx 官方直供」。未確認台灣三大法人資料產品；不以其他國家 insider feed 替代。

狀態：文件批次 EOD **AVAILABLE**；商用展示 **LICENSE_PENDING**；TWO 實際日期／覆蓋與 Sites **NOT_TESTED**；成交值、原始量及完整還原 OHLC 契約 **UNVERIFIED**；法人 **UNVERIFIED**。

## B. 富邦證券新一代 API

### 功能、認證與 Sites 限制

[Snapshot](https://www.fbs.com.tw/TradeAPI/docs/market-data/http-api/snapshot/quotes/)明列 `snapshot/quotes/OTC` 與 `type=COMMONSTOCK`；欄位包括 symbol/name、OHLC、change、changePercent、tradeVolume、tradeValue 及日期／更新時間。這在功能上最接近 OTC 熱力圖，惟單位及一般交易／零股／鉅額範圍必須逐來源標記，不能默認與官方日報總量相同。

[歷史 K 規格](https://www.fbs.com.tw/TradeAPI/docs/market-data/http-api/historical/candles/)支援 15／60 分及 D／W／M，`adjusted=true` 僅適用日週月；單次範圍小於一年，上市櫃日資料文件起點為 2010，分 K 為 2023-05-23，實際標的與帳號權限另驗。不能據此宣稱 Stock Lens 已可顯示。

[申請流程](https://www.fbs.com.tw/TradeAPI/docs/trading/prepare/)涉及開戶、憑證、聲明與連線測試。[API Key](https://www.fbs.com.tw/TradeAPI/docs/trading/api-key-apply/)可限行情權限、IP 及有效期，但不等於免除既有登入與憑證。[行情連線範例](https://www.fbs.com.tw/TradeAPI/docs/market-data/making-connection/)仍先 SDK 登入再建立行情客戶端。一般 Linux／Node.js 支援不代表 Sites Workers 可執行原生 SDK、讀取憑證檔或維持其 session。必須由富邦確認受支援的直接 HTTP 認證與更新方式；若強制依賴外部常駐 SDK，則不符合本專案固定架構，停止接入而非新增橋接服務。

[速率限制](https://www.fbs.com.tw/TradeAPI/docs/market-data/rate-limit/)：日內與快照各 300／分鐘、歷史 60／分鐘，超限 429。只能集中取市場快照與按需歷史，不能多帳號或大量逐檔規避限制。

### 授權與費用

[使用規範](https://www.fbs.com.tw/TradeAPI/docs/market-data/intro/)明列第三人傳送、出售、出租及再授權的限制；會員登入或 owner-private 不自動解決第三人資料使用權。**普通券商帳號 API 權限不等於整個 Stock Lens 會員網站展示權。** 官方也說明 Web API 資料及技術供應關係；不能把富邦通道當成與既有 Fugle 授權無關的規避方式。

沒有取得可適用本案的全市場網站展示／商用費用；預算為「需富邦及相關權利人書面報價」，不報成免費。不讀取或借用現有 Fugle Key。官網存在 ownership 資料類別，但本輪沒有確認完整 OTC 逐日三大法人契約，仍需獨立來源。

狀態：功能文件 **AVAILABLE**；會員網站展示 **LICENSE_PENDING**；Sites 認證與 SDK 相容性 **UNVERIFIED**；實際帳號 API 與 Sites **NOT_TESTED**；法人歷史覆蓋 **UNVERIFIED**。

## C. FinMind

### 能力及資料口徑

[技術面文件](https://finmind.github.io/tutor/TaiwanMarket/Technical/)提供 `TaiwanStockInfo`、`TaiwanStockTradingDate`、`TaiwanStockPrice` 與 `TaiwanStockPriceAdj`；日收涵蓋上市櫃，提供 OHLC、成交量值及 spread，批次可不帶 data_id 查特定日期。使用 `https://api.finmindtrade.com/api/v4/data`，文件示例支援 Authorization Bearer；不必在 Sites 引入 Python SDK。名稱、市場另由 Info 與可信母體核對。spread 的名稱不可直接解讀成百分比，須與實際價格單位、公司行動及官方樣本確認。

文件有無成交 raw 價格為 0、還原表沿用既有價格的情況；不能將此當成新成交 K。還原價基準會隨最新交易日及公司行動改變，須與同批 raw 比對、保留版本，不接不同修訂的尾端。

[法人文件](https://finmind.github.io/tutor/TaiwanMarket/Chip/)有 `TaiwanStockInstitutionalInvestorsBuySell`，按股號／日期／法人類別回傳 buy、sell，亦有全市場批次。必須分清 Foreign_Investor、Foreign_Dealer_Self、Dealer_self、Dealer_Hedging 與歷史 Dealer，對照本案外資／自營商定義後再加總；保留原始股數，畫面最後換張取整。不能拿興櫃由淨額拆成的單邊值當成 OTC 原始買賣總量。60 日以實際有效日期及缺漏判斷，不以請求天數當完成。

### 費用、Reader 與授權

[官方價格及用途表](https://finmind.github.io/Pricing/)：Free／Backer／Sponsor 僅非商用；Sponsor Pro 為 NT$3,330／月或 NT$29,620／年、20,000 次／小時。Pro 包含低階批次與還原資料能力；**付款前仍須確認目前方案及目標資料集**。這是訂閱底價，不含另需的來源展示授權。

同一頁明列：商業產品可用，但原始資料再散布／鏡像 API、即時資料對外直接展示不允許。需要 FinMind 來源標示。[資料授權說明](https://finmind.github.io/Disclaimer/)另外區分 API 服務權與原資料權；對外提供仍須確認原來源必要授權。

因此不能宣稱 Sponsor Pro 已允許現有 Source HMAC Reader。須書面描述兩站同一營運者、Source server-only Key、無通用下載服務、會員分析與熱力圖展示、快取及歷史保存，請供應商界定可接受的衍生展示和跨站後端資料傳輸。不得把大量原始 rows 簡單換欄位就稱作衍生產品。

狀態：資料集與 HTTP 文件 **AVAILABLE**；本案 Reader／展示條件 **LICENSE_PENDING**；Sites 真實 API、最新日與覆蓋率 **NOT_TESTED**。沒有查閱目前私密帳號／方案或假設既有 Token 可用。

## 開源專案比較

實際閱讀 [sparkfang-hub/taiwan-market-toolkit](https://github.com/sparkfang-hub/taiwan-market-toolkit/tree/36abccf312ffe2fd50a38f548314dfd7f5acf54e)，本輪查核 main commit `36abccf312ffe2fd50a38f548314dfd7f5acf54e`。MIT 軟體授權需保留聲明，**不授予其上游行情的使用權**。

已讀 `normalize.py`、`calendar.py`、`corporate_actions.py`、`history_cache.py`、`docs/data-sources.md`、`docs/architecture.md`、LICENSE。可借鑑：

1. Decimal 價格、ROC 日期及欄位對應與驗證分離，未知值不變成 0。
2. 日曆明確接受停市及補班開市覆寫，不能把週一至五當官方已發布日。該專案也未宣稱已有獨立可靠 TPEx 假日日曆。
3. 公司行動保留原始事件類型及 null，不能憑股價斷層製造調整係數。
4. 快取原回應與來源／日期／雜湊；相同內容冪等，異動要明確修訂。
5. TPEx 普通股月歷史的張→股、千元→元轉換只對明確商品範圍成立，拒絕不明單位。

該專案仍依賴 TPEx 官方 HTTP，不提供已驗證可避開本站 302 的新資料通道；其 Python、本機 snapshot 或 source-smoke workflow 不移植到本站。這是方法參考，不能作為 Sites 連線證據。本輪沒有複製程式或資料。

## 最小整合位置（本輪未實作）

先確認授權和一次有界 Sites 原生讀取，再新增一個 **Source-only** Provider，例如 `lib/vendor-finmind-market.ts`（提案新檔）。不先購買或全面重構 Provider 框架。

| 已存在位置 | 最小修改責任 |
| --- | --- |
| Source `lib/official-online-market.ts` | 既有官方優先；被批准的 OTC 後備 Provider；沿用 single-flight、限時、有限 bytes、短快取、錯誤保留可信資料。快取 key 加 provider／schema／date，避免跨來源影射 |
| Source `lib/otc-market-adapter.ts`、`lib/canonical-market.ts` | 供應商原欄位映射；身分、OHLC、量值、日期及 coverage 驗證；不將 vendor 寫成 official |
| `lib/official-change-reference.ts`、`lib/data-integrity.ts`、`lib/live-market.ts` | 現有 proof 明確只接受 TPEx 官方 Change。不能把 vendor 輸入偽裝成該 proof；如批准供應商差額參考，另設可驗證的 provider-specific proof 與 method |
| Source `lib/market-reader-source.ts` | stockQuoteRead／heatmap／history 共用標準化結果，保持原 HMAC 授權及回應範圍；先確認 Reader 使用條款 |
| Source `lib/tpex-quote-history.ts` 或新的 vendor history helper | 保留原官方路徑，新增有限日期窗 vendor 歷史，驗證資料日、單位、公司行動；不得以報價替歷史 |
| Source `lib/institutional-history-sync.ts`、`lib/official-institutional-page.ts` | 只在獲准後接法人 fallback；provider／市場／日期去重、分頁續跑及完整期間統計 |
| `lib/timeframes.ts`、`lib/adjusted-window.ts`、`lib/reader-history-validation.ts`、`lib/stock-resolved.ts` | 已有 `validatedAdjusted()` 可參考；增加供應商 raw／adjusted／action 同批驗證與修訂資料，不移除原完整性檢查 |
| Locked `lib/locked-v2-market-reader.ts`、兩邊 `lib/market-reader-protocol.ts` | 原協定能帶必要 metadata 就不改；如擴欄位，只同步 Schema／驗證，不讓 Locked 持有 Provider Key 或外連供應商 |

現有 `v2-data.ts`、`institutional-history-sync.ts`、`revenue-history.ts` 等已有 FinMind 呼叫，不代表現部署已合法啟用或已成功。尤其 `v2-data.ts` 某些路徑會寫入 D1；未批准不得由新的 read-only fallback 意外觸發。

可共用：公司母體、標準化、日曆、行情／熱力圖、K 線計算、快取與 Reader。須獨立驗證：官方法人、各家價格與成交單位、還原事件／基準、盤中 15／60 分 K、網站展示權。不能用單一價格 API 推算法人或缺少的分時棒。

## 導入門檻及下一個最小動作

1. **先取得 FinMind 書面用途確認**：兩個具名網站、自家 HMAC 後端、盤後資料／分析展示、快取／保存、是否構成原始資料再散布，以及原資料授權要求。不在本輪寄信。
2. 確認後才由擁有者批准方案與安全配置。憑證只放 Source server-only Secret，不放 Locked、前端、URL、日誌或 GitHub；本輪不建立或讀取。
3. 開關預設關閉，在 Sites 原生 runtime 各做有限次 Info／單日 batch／樣本 history／法人測試；先記錄 HTTP、日期、欄位、單位、rows 與缺漏，不作 D1 寫入。302／403 停止，429 有界退避，不增加代理。
4. 與當日官方母體及 6274／6173／3105 核對，回報成功／失敗／無成交／參考價未證實數。原始與還原歷史另測公司行動樣本，不能拿 adjusted_close 或沿用值冒充完整還原 OHLCV。
5. 只有 coverage、授權、會員失敗不扣次及 HMAC 驗收通過，才另行部署；D1 歷史寫入仍遵守原有批准與可復原要求。

本輪未執行 Build／行情測試，原因是只有報告變更；不以無關測試替代缺少的 API 及授權證據。

## 正式站保持原狀

- [Unlocked](https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/)：既有已核對 v58，Deployment `appgdep_6adce94fda988191b7d056d51acac8cc`。
- [Locked](https://stock-lens-deployment-probe.jacky-peggy-6679.chatgpt.site/)：既有已核對 v32，Deployment `appgdep_6adce9771f9c8191a5f647ea0152c505`。
- 這是前輪部署記錄，本輪沒有重新驗收價格或更新資料日期，也沒有重新部署。

結論狀態：可行性報告 **完成**；三家原生 Sites 取數 **NOT_TESTED**；第三方正式啟用 **LICENSE_PENDING**。本輪到此停止。
