# 市場資料整合工程 — 最終驗收

固定起點：Source PR #63 `eda90387a47cfe022148251cbb8825bd33482f1d`，Locked 正式 v32 `2533646d0405679c83b349ed109b6289c01b2be8`。PR #62 固定 `9ac89a171763eeab30795f4b8a39bcded6851817` 不變。獨立候選分支：`fix/market-data-integration`／`fix/locked-market-data-integration`。

| 里程碑 | 結果 | 已交付／剩餘條件 |
| --- | --- | --- |
| A：TPEx 全市場 | **SOURCE_BLOCKED** | 保留 PR #63 解析／Change 修復；沒有最新完整母體，不冒充全市場成功 |
| B：Source／Locked | **PASS，隔離候選** | 真正兩個 checkout 的 Source handler／Locked Reader，4 個場景端到端，7 個共用實作檔一致 |
| C：K 線／指標 | **PARTIAL** | 原始 K、同口徑週月聚合、快取／選擇／重疊窗口與 SSR 渲染修正；真實還原來源與瀏覽器驗收未完成 |
| 正式發布 | **NOT EXECUTED** | D1 零寫入，Writer／Automation 不啟用，Secret／會員不修改 |

## A：來源狀態

見 [A／B 檢查紀錄](market-integration-ab.md) 與 [上一輪來源證據](tpex-round1-recovery-evidence.json)。目前 enforced Codex policy 不含 TPEx，上一輪有界請求是 CONNECT 403（29ms），未到官方，status／schema／日期未知。本輪不重試同一 host。保存的正式 Sites v56 證據為 HTTP302 → 同源 `/errors`，不是代理403；不能因此斷言一定是 IP 封鎖或某認證失效。

主 OpenAPI、每日收盤 OpenAPI、既有官方 CSV／歷史路徑全部保留；沒有添加不明網址、代理或新 Provider。無法下載最新 OpenAPI 規格，當前規格核對 UNVERIFIED。完整官方母體、有效股票數、Change 全市場覆蓋率 UNKNOWN。10/22 三檔選定欄位不是全市場回應，不能替代上述驗收。沒有宣稱找到目前可用的替代來源。

## B：消除已知驗證器版本落差

Source 的 PR #63 以官方 Close／Change 建立當日參考價，而 Locked v32 原 validator 只接受有前一交易日日期的 previous，會拒絕同日 official-change 證據。獨立 Locked 候選移植 `official-change-reference.ts`／`data-integrity.ts`／`live-market.ts`，不改 Reader protocol、membership、Supabase、Session 或額度邏輯。

新增 `tests/market-source-locked-integration.test.mjs` 直接 bundle 實際兩個候選，不使用只有新版共享驗證器的 frozen fixture 冒充 Locked 候選：

- 留存 TWSE＋TPEx 三股：混合熱力圖、quote、summary 價格／日期／Change 一致。
- 合成 Change 缺失：6274 保持 null／灰色，不變成 0%。
- 合成 TPEx 302：TWSE 熱力圖與 T86 資金資料獨立可讀，不用行情捏造 OTC 法人排行榜。
- 匿名 Reader 被拒絕、HMAC audience 正確、Source D1 total_changes 不增；Locked 若嘗試本機 DB 或會員／扣次函式則直接使測試失敗。

後續同步圖表修正後，共用 7 檔逐位元組比對一致。Source 保持原 `DB`，Locked 保持 `d1:null`。完整會員／HMAC／額度回歸另外通過。相容性 PASS 只涵蓋隔離候選，不宣稱正式 v32 已更新。

## C：已證實並修正的缺陷

1. **歷史回應選擇**：`stock-chart-state.ts` 原本無條件偏好 history.raw／history.adjusted。現在逐候選驗證，選最新可用 raw，阻止更長但同日價格衝突的舊歷史覆蓋 Source；無效 adjusted reply 不再遮住另一個合法 candidate。Raw 與 adjusted 沒有互相冒充的 fallback。
2. **有界 raw 窗口**：`adjusted-window.ts` 原先要求整個 stored adjusted 序列都出現在 raw，舊前綴超出有限 raw 範圍會整批拒絕。現在先校驗完整提供序列，再僅保留與 raw 精確配對的重疊窗口；內部缺日、版本／市場／股票、OHLC／factor、volume 與末端 factor=1 anchor 的檢查仍保留。公開 trimmedOutsideRawCount／有效起訖，不新增任何係數或日期。
3. **同日價格修訂**：`chart-view.ts` 原 cache key 只有陣列身分、日期、週期／revision；同陣列同日 OHLCV 修訂可能留下舊均線及週月棒。現在以 OHLCV／日期／成交值簽章失效快取；這只是 cache identity，不冒充 publication hash。
4. **短週期指標**：先聚合選定價格口徑，再計算指標；MA5/10/20/60 仍按實際棒數。KD 未滿9根、MACD訊號未滿34根不顯示預熱種子為有效訊號；短序列不給完整均線／五項評分。既有 analyze 公式與持久化核心未改。
5. **圖表呈現**：CandleChart 價格範圍納入所有已顯示 MA，修正日／週／月 MA 在 K 棒範圍外遭裁切；chart data 帶入所選 basis metadata。加入受限 initialWidth 用於同元件的390／1024隔離 SSR；正式頁預設與原拖動方式不變。Pointer／pinch／crosshair／缺口演算法不改。

### 實際留存 raw 資料

| 股票 | 原始來源標記 | 有效期間 | 日棒 | 週棒 | 月棒 | 真實還原驗收 |
| --- | --- | --- | --- | --- | --- | --- |
| 2330 | TWSE 官方月成交行情 | 2026-10-01～2026-10-22 | 15 | 4 | 1 | UNAVAILABLE |
| 1303 | TWSE 官方月成交行情 | 2026-10-01～2026-10-22 | 15 | 4 | 1 | UNAVAILABLE |
| 6173 | TPEx 每日收盤 OpenAPI | 2026-10-22～2026-10-22 | 1 | 1 | 1 | UNAVAILABLE |

2330／1303 的15根是官方月成交回應實際公布資料，不填補其他月份；6173 僅有單日原欄位，日／週／月各1棒，不表示取得歷史。另以2330留存267根原始歷史驗證可計算MA60／KD／MACD，最後日期2026-09-11；絕不冒充10/22指標。

缺少調整證據的真實樣本，adjusted mode 均明確返回 unavailable。用於檢查選擇、重疊與 volume 不變的0.9／1係數是**合成價格口徑故障案例**，不是官方還原資料或公司行動驗收。

已保存的正式調查（Locked commit `608ac843a84b662eff5b5fcea3963c866609d20f`，`reports/adjusted-k-production-investigation.md`）記錄2026-10-25觀測時2330儲存0筆、1303為265筆至10/13；沒有完整raw配對與公司行動覆蓋證據。這是歷史資料，不是本輪新D1查詢。本輪不產生係數、不解開Writer、不用FinMind／Yahoo或其他外部服務補齊。

### 渲染驗收界線

實際 CandleChart 元件於390px與1024px，針對三股、三週期執行18次React SSR渲染。檢查SVG K棒／成交量／MA、有限座標、價格軸與缺口控制、viewport形狀；保存6份raw HTML，manifest見JSON。另驗證raw→adjusted→raw狀態／均線／volume，僅合成且明示的adjusted案例可顯示。

**沒有可用的受支援 cua_repl／瀏覽器工具。** 未啟動替代預覽或安裝瀏覽器；沒有手機截圖、hydration、實際觸摸拖動或Safari驗收。SSR PASS不等於手機正式站PASS；這些維持PENDING。

## 測試／Build與既有失敗

- Source完整受影響回歸273/273；最後新增同日歷史競態案例另外PASS，合計274個不同Source案例。
- Locked回歸71/71；Production artifact4/4；合計349個不同案例。重跑的13／14項聚焦案例不重複計數。
- Source／Locked Production Build均PASS。TypeScript分別仍有127／137條既有診斷，與各自基準比對新增0；不宣稱整個typecheck全綠。
- 早期完整回歸發現Source9項、Locked1項失敗，均在未修改基準重現：7個圖表測試仍釘住v57前的舊尺寸，1個舊跨tab DOM順序假設，Source另1個legacy snapshot測試沒隔離Writer capability。只更新測試的現行基準／tab語意／明示legacy unit隔離，不放寬正式權限；原Writer-off與D1零變動回歸仍全部執行。
- PR #62的Writer／checkpoint／lease／publication／update控制與正式hosting等保護檔逐一比對不變。沒有migration、Secret、Automation或正式資料異動。

## Git候選與正式站

B階段紀錄：Source `dbf8018`，Locked `0081288`；最終程式與驗收位於同分支後續C提交，正式站未部署。兩個候選須一起審查／移植共用檔，不能只升Source。

| 正式站（本輪未重新查驗或部署） | 保留版本 | 既有Deployment ID | 網址 |
| --- | --- | --- | --- |
| Unlocked | v61／Revision23 | `appgdep_6ade8f4b6c9c81919a1f7ce6df3bee25` | https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/ |
| Locked | v32 | `appgdep_6adce9771f9c8191a5f647ea0152c505` | https://stock-lens-deployment-probe.jacky-peggy-6679.chatgpt.site/ |

正式資料日期沒有本輪新驗收。外部剩餘條件為TPEx合法可達的完整行情回應、可核對的完整公司行動／還原配對資料，以及受支援瀏覽器驗收能力；並保留原部署migration／D1復原Gate。未要求使用者重跑診斷，未宣稱已恢復全市場或無人值守更新。完成本輪後STOP。
