# 還原 K 空白 — 單一驗收報告

基準 Source PR #64 `6d47f6f2d30e9e52acc6baf812aa15377b3821b3`、Locked PR #65 `e57ad012d705b3ba8e9a28e2a6454894e132e556`。PR #62 固定核心不改。本輪僅唯讀查正式市場資料，沒有正式 D1 寫入、Writer／Automation、Secret、會員／額度或部署變更。

結論：**已修復可重現程式缺陷，真實留存資料的有效短窗口可通過 API／Reader／圖表隔離回放；未完成正式 iPhone 修復驗收，也不能為2330創造不存在的還原資料。**

## 1. 空白的真正原因與證據

必須分開「資料不存在」與「有效資料被忽略」，不能從相同的空白畫面猜測同一原因。

- **已重現前端缺陷**：`ensureHistory` 原先只要 `historyData.adjusted.length>0` 就停止補讀，即使 Resolver／adjustedWindow 已拒絕該陣列。非空但不合法的快取會造成沒有 K 棒、沒有 MA，且不再向已可回覆有效歷史的 API 請求。本輪以實際留存1303資料及明示的錯誤 volume 故障重現，再驗證有效8根回應可恢復模型。
- **只在完整 sourceData 成功後才可讀歷史**：原 `!sourceData` 提前返回，summary-only 頁面即使有合法股號也不能取得獨立 history。現在由目前 selectedId／同股票資料驅動，維持原 API、會員與 HMAC；換股使舊請求 generation 失效，回應 symbol 不符則拒絕。
- **讀取錯誤被吞掉**：`readAdjusted(...).catch(()=>[])` 把 D1 拒絕／逾時與空表混成同一結果。本輪區分 `ADJUSTED_STORE_READ_FAILED`、空歷史、無 raw 配對、日期缺口、volume／factor／revision 不符；不輸出 SQL 或原始例外。若仍有能與 raw 完整驗證的既有 detail snapshot，保留其有效窗口，標記 retained selection 與 storeError，不製造新價格。
- **技術日期錯配**：原技術標籤取 raw 最後日期，即使選的是較舊 adjusted 窗口；現在以實際圖表／指標 inputDate 為準。
- **資料本身缺口**：既有完整表調查記錄2330無 adjusted rows；本輪沒有重新完整掃描，所以不能聲稱目前整庫依然0。沒有取得任何可驗證2330還原序列，不能靠修圖表生成。

沒有正式 history API／使用者該次請求的端到端證據，因此不能聲稱以上某一項已被唯一證實為該張正式 iPhone 截圖的原因。可重現的程式故障與正式驗收限制分開列示。

## 2. 實際資料、筆數與期間

### 本輪來源查核

使用 Sites 原生唯讀工具先核對原 Source `DB`，再讀 `adjusted_price_history` 一頁25筆，無截斷：1303、2025-09-08～2025-10-15。與既有保存市場資料前25筆逐值一致；未反覆掃85頁、不讀會員表。**這不證明整表未變，也不證明現在總數265或2330缺席。**

另於 Codex 執行環境（不是 Sites）對原 TWSE STOCK_DAY 各做一次6秒／2MB、不跟隨轉址的官方查詢：2330、6949 HTTP200，核對 JSON stat、月份、股號／標題及15筆原始OHLCV；1303 HTTP307、HTML、沒有可用Location，停止，不當成功。兩個成功回應最後資料日為10/22；回傳的20261001是查詢月份，不冒充每日最新日期。1303回放使用既有官方月回應。完整 URL／hash／status 見 `adjusted-k-p0-evidence.json`。

| 股票 | 可核對 raw | 留存 D1 adjusted | 可與 raw 嚴格配對的窗口 | 本輪界線 |
| --- | --- | --- | --- | --- |
| 2330 | 15根，10/1～10/22 | 歷史完整調查為0；本輪未重算整表 | 未取得可驗證序列 | Raw正常，adjusted不可用 |
| 1303 | 留存官方15根，10/1～10/22 | 留存265根，2025-09-08～2026-10-13；本輪確認前25筆 | **8根，10/1～10/13** | 有效短窗口；不稱265根都已配對 |
| 6949 | 本輪官方15根，10/1～10/22 | 留存258根，2025-09-09～2026-10-14，未作新全表讀取 | **9根，10/1～10/14** | 只驗證已配對窗口，不外推完整公司行動覆蓋 |

1303 revision `8af024f143810449fda1f56e1e36b2c55b1e9ae5370184701378a616812ead4e`；6949 revision `5b1f4806de46ef1961a40cbc5c7ad9b402b2be54458cf9e891d1d59c7d25abe0`。保留 D1 已存 factor，沒有計算新因子。可用窗口各日 OHLC 與係數／raw 配對、成交量相等、版本一致、末端 factor=1 anchor 通過。較早未配對區間與全部公司行動來源沿革沒有因此獲得完整驗收。

### 1303逐層隔離追蹤

| 層 | Raw／adjusted | 日期／狀態 |
| --- | --- | --- |
| 留存官方 OHLCV | 15／不適用 | 10/1～10/22 |
| 留存 D1 市場表 | 不適用／265 | 2025-09-08～10/13，既有版本 |
| detailSnapshot | 15／8 | 原始欄位、volume、factor、revision通過；剔除 raw 窗口外舊前綴 |
| Source history API | 15／8 | **隔離HTTP200**，raw截至10/22、adjusted截至10/13、partial |
| Signed Reader／Locked候選 | 15／8 | 實際Locked Reader驗章通過，保留同樣trace與revision；D1變動0 |
| Resolver／stock-chart-state | 15／8 | adjusted選8根，raw選15根；禁止相互冒充 |
| 日／週／月及3／6／12月範圍 | 各自從所選basis聚合 | 保留有效起訖；選6個月不會憑空變成6個月資料 |
| CandleChart | 8根adjusted輸入 | 390px SSR有K棒、volume及可計算MA；非瀏覽器證據 |
| 正式Source API／手機 | 未測 | 不把上述隔離HTTP200當成正式HTTP200 |

## 3. 實際程式修復位置

- `lib/adjusted-window.ts`：新增 `inspectAdjustedWindow`，提供拒絕碼、raw／candidate／accepted筆數、起訖、revision。`adjustedWindow`仍是同一嚴格驗證的包裝；非陣列安全拒絕，不解除OHLCV、日期、因子、版本或volume檢查。
- `lib/stock-chart-state.ts`：抽出共用 `selectRawChartBars`，讓補讀條件與真正圖表使用同一個raw選擇，不產生兩套判定。
- `lib/adjusted-history-state.ts`：用有效窗口而非陣列長度判定可用。
- `lib/v2-data.ts`：區分空表與讀取失敗，重驗可保留的detail窗口，回傳 adjustmentTrace；讀取路徑不宣稱背景正在建立。legacy生成函式／Writer未修改。
- `lib/market-reader-source.ts`：既有 history 回應簽章內附加安全trace，不改HMAC或授權契約。
- 兩邊 `stock-home.tsx`：修復補讀、summary-only／換股防競態、錯誤碼處理、依所選模式顯示指標日期。缺資料時揭露實際原因與筆數，不只是換文字；一般K保持獨立可用。

## 4. 2330、1303是否真的顯示？

- **2330：還不能。** 真實raw正常；沒有足以驗證的adjusted資料。缺資料維持unavailable，不把raw當還原。
- **1303：真實留存8根的程式閉環及390px SSR可以顯示；正式網站尚未驗收。** MA5可算；MA10／20／60因筆數不足維持「—」。
- **6949：真實留存9根配對窗口可顯示於隔離圖表。** 不把它擴大成全期間還原成功；MACD／MA60仍不足。

3／6／12月與日／週／月切換用同一有效basis重新聚合。短週／月序列不夠的指標維持不可用，不用日K的MA冒充週／月MA。

## 5. 剩餘不可替代證據

2330需要有來源、有效revision及完整事件覆蓋的還原資料／公司行動因子，並與同日官方raw配對。1303／6949若要顯示更多期間及MA60，需要可核對的更長raw序列和對應還原窗口，而不是從adjusted除以factor反推raw自證正確。既有表source標籤本身不代表完整事件來源已驗證。

正式修復確認仍需安全放行後的真實Source history API／手機請求驗收；本輪不部署、不解開Writer，也不要求使用者反覆操作。

## 6. 雙站修正與測試

Source與Locked的adjusted-window／adjusted-history-state／stock-chart-state一致，v2-data只做各自分支對應patch，不覆蓋分支差異。會員、Session、HMAC、quota、Secret、hosting、schema、PR62核心保護檔不改。

- 還原與相關Source162、Locked71、封裝4：**237/237 PASS**。
- 真實D1／官方回應回放、實際Source→實際Locked history、既有窗口與共用比對的聚焦測試全部通過，不重複累加。
- 擴展v2-data測試：兩邊各18/19，**相同一項既有月營收測試在兩個基準也失敗**；與本輪無關，不改營收模組。包含擴展測試總計273 PASS／2既有FAIL，不能稱全綠。
- 兩邊Production Build PASS；TypeScript仍有127／137條既有診斷，新增0。
- 原始證據與機器統計：`reports/adjusted-k-p0-evidence.json`；留存公開市場fixture明示來源與觀測限制。

## 7. 真實手機驗收與正式部署

**未完成真實瀏覽器／Safari／正式手機驗收。** 沒有可用受支援cua/browser，390px SSR不是截圖、觸摸或正式畫面證據，不作替代宣告。已保留靜態HTML驗證輸出供查核，但不稱手機修復已完成。

正式站沒有更新：Unlocked v61／Revision23，Deployment `appgdep_6ade8f4b6c9c81919a1f7ce6df3bee25`，https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/ ；Locked v32，Deployment `appgdep_6adce9771f9c8191a5f647ea0152c505`，https://stock-lens-deployment-probe.jacky-peggy-6679.chatgpt.site/ 。這是保留metadata，不是本輪新Runtime核對。

完成本輪後STOP；不擴大到TPEx、營收或其他模組。
