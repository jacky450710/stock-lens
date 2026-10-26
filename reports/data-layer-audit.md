# Stock Lens V2 資料層稽核與最小改善計畫

稽核時間：2026/10/26 10:00 Asia/Taipei（02:00 UTC）。本輪只有唯讀檢查與報告，未修改程式、設定、Secret、D1、會員、HMAC、額度或部署，未呼叫任何行情供應商。

## 0. 證據與正式基準

- 正式 Source：Unlocked v61 / Revision23，應用 Commit `b48b9386bd27cf593d4e4fee3a0a495f71083cdd`；本輪 native get_site 回傳 latest_version=61，環境 revision=23。
- 正式 Locked：v32，應用 Commit `2533646d0405679c83b349ed109b6289c01b2be8`；本輪未修改，也未把候選當成已部署。
- OTC Change 候選 `2dbb97c` / `f88a9ca`：未部署；正式 v61 的 lib/official-change-reference.ts 尚不存在。
- 還原 K 有界原始期間候選 `522389c` / `bff5afb`：未部署，與 OTC 候選分支獨立。
- **F：已確認**，來自正式 metadata／D1 唯讀／已保存 native 回應；**C：程式可推論**，不等於本輪線上成功；**U：未驗證／工具不可讀取**。日期是最後可證實的資料日期，不是宣稱官方今天仍只發布到該日。
- 新證據：本輪完整讀完 data_snapshots 索引18頁、441筆，next_offset=null，metadata 未截斷；institutional_daily_history 僅讀第一頁25筆，仍有 next_offset，不把它當全表數量。
- 舊證據：2026/10/25 adjusted_price_history 全表盤點2115筆／8股票，以及保存的1303/6949共523筆公開市場資料；這不是本輪重新盤點整張 adjusted 表。
- 未重跑已通過測試或 Build；報告專用分支僅新增 reports。未測 TPEx302端點、未啟用 HTTP 診斷。

證據檔：
- [本輪 metadata 與完整索引](data-layer-audit-runtime-metadata.json)
- [保存的正式線上資料事件](data-layer-audit-saved-runtime-events.json)
- [還原 K 真實保存資料回放](data-layer-audit-adjusted-replay.json)
- [OTC 三檔真實摘錄回放](data-layer-audit-otc-replay.json)
- [先前完整還原表盤點（舊觀察時間，不是本輪重讀）](data-layer-audit-prior-adjusted-inventory.md)
- [保存的1303公司行動單chunk內容](data-layer-audit-saved-corporate-actions-1303.json)

## 1. 資料層健康檢查表

表內「key／日快照數」不等於股票筆數或有效交易日數；chunk 數不等於 K 棒數。沒有完整母體時不計算覆蓋百分比。

| 資料集／狀態 | Provider、取得與標準化路徑 | D1／快取與保存狀態 | 最後可證實日期／數量 | 更新、共用與缺口 |
|---|---|---|---|---|
| 上市日收／前收 PARTIAL | TWSE MI_INDEX → official-online-market.parse → validatedOfficialPriceRows → priceIntegrity；前收另查 previousTwse | official-price-day:TWSE:* 8個日快照key；isolate pending/cache、edge120秒 | F：保存 native HTTP200，10/22價格1242筆；D1日快照止10/16。1242不等於全證券完整母體 | C：首頁/個股會直連讀取；回應通常 persisted=false。前收只回退週末，未共用官方休市日曆，休市前收可能驗證失敗。報價、熱力圖、資金流共用 officialOnline，但不同 isolate 不保證合併 |
| 上櫃日收／前收 BLOCKED/PARTIAL | TPEx tpex_mainboard_quotes，既有 daily_close_quotes fallback；normalizeOtcMarket → priceIntegrity → canonicalMarketRecord | official-price-day:TPEx:2026-10-08 指標1個／226chunks；短期線上快取值本輪不可直接匯出 | F：保存 native10/22曾有868筆有效OHLCV、868前收未驗證；後續有302。只有6274/6173/3105三檔原始Change摘錄；全市場今日成功數U | C：正式 Adapter 先清空Change，僅保留providerChange，再依賴另一個前日查詢；驗證及live-quote閘門也會清掉未定日前收。灰色保護正確。官方失敗與程式丟欄位是兩個問題 |
| 原始日K PARTIAL | 舊stock快照 → trustedAnalysisHistory；缺資料走 TWSE STOCK_DAY四個月 read-through；缺日走 onlineHistory/nativeHistory | stock:* 26個key、日期10/08～10/16；按symbol/through的短快取；新增歷史多為response-only | F：stock:2330與1303 metadata10/16，6949為10/14；各完整raw棒數U。保存TWSE10月1303/2330樣本至10/22 | C：已能在回應合併驗證OHLCV，但未同步寫回歷史；換isolate或快取過期可再抓月資料。新報價不代表完整日K已儲存 |
| 週／月K PARTIAL | timeframes.aggregateBars，由選定原始或還原日序列聚合，chart-view分析 | 無獨立週/月資料表；WeakMap以series物件與週期等作key | 日期／覆蓋繼承實際日K；不能用最新報價日期冒充 | 已共用演算法，主要缺口是上游序列落後／不足，不需要另購週月來源 |
| 還原K／公司行動 BLOCKED/PARTIAL | v2-data.actionsFor（舊FinMind事件＋Yahoo事件coverage）→ corporateSeries → adjustDailyBars → persistPrices | adjusted_price_history；corporate-actions:* 8個key；v2:detail:* 8個key | F：舊完整盤點2115筆／8股；2330=0；1303=265止10/13；6949=258止10/14。全部raw配對與正式API接受數U | C：正式Worker history不執行legacy build；現行原生Writer範圍不含此表。資料缺失、版本過期、期間驗證拒絕應分開，不可一般K冒充 |
| 15分K BLOCKED | Source publishedIntraday，合格已存快照優先；許可閘門下可讀既有Fugle historical/candles timeframe15 | intraday15:* 索引0；isolate key含市場/股票/15，pending、限流及cooldown | F：沒有15分已存快照key；實際最新可信線上15分筆數／日期U | C：Source有合約字串與fallback設定、Secret存在，但不證明API權益或網站展示授權；本輪不呼叫。不能由日K製造 |
| 60分K BLOCKED/PARTIAL | 同上timeframe60；舊Yahoo路徑仍留在legacy模組，不能當正式Source當前路徑 | intraday60:* 8個key，全部metadata10/16；無獨立表 | F：有8股舊快照指標，2330在內；實際K棒數／有效性U；不能因key存在就算可畫 | Live gate：MARKET_INTRADAY_LIVE_ENABLED未列出，fallback=1＋contract=lots-start-regular-v1依程式可允許嘗試；實際授權、足量歷史與API結果未驗證。僅memory保存新結果 |
| 三大法人逐日／期間 PARTIAL | TWSE T86、TPEx OpenAPI／既有dailyTrade；officialInstitutionalPage每頁4日、2並行；institutionalPeriods共享計算 | institutional_daily_history；institutional-history:market:*；dayCache64日/24MB＋edge900秒；前端resumes900秒 | F：保存native TWSE10/22共1072筆；TPEx302。D1 TWSE有66個市場日key至10/16，其中18個週末；TPEx同前綴0。第一頁有TWSE T86及舊FinMind來源混存；全表有效行數U | 66key至多48個非週末日期，仍須扣實際休市並驗證payload，不是60個有效交易日。新官方分頁不持久保存；前端／isolate續跑不保證跨重開長存 |
| 914／3/5/10/20/30/60日 PARTIAL | institutionalPeriods → stock-resolved／stock-visual-data／decision-engine | 無另一套914原始資料；依同一法人日序列與官方calendar | 正式完整60日逐股驗收U；不能把partial累計當完整期間 | 期間計算已有complete閘門。integrated-observation明載未提供的914專屬規則不杜撰；目前不能宣稱獨立完整914模型已驗收 |
| 熱力圖 PARTIAL | Source heatmap分別officialOnline兩市場；失敗市場才readFullHeatmap；onlineHeatmap → canonicalMarketRecord → universe/filter → heatmapTone | 舊market-heatmap快照1個，metadata10/14／92chunks；新行情主要edge/isolate | F：TWSE線上10/22；TPEx保存成功10/22但Change全灰；新舊來源全市場有效率U | TopN在分類後套用，成交值決定面積。顏色null→灰正確；不是改CSS可解決。舊快照全域日期不代表每列同日 |
| 資金星圖／法人排行榜 PARTIAL | onlineFlow → institutionalFlowView（僅同日price join）；fallback nativeInstitutionalView；anomaly另讀保存法人序列 | market-flow summary10/14／71chunks；history10/08／459chunks；逐股／異常快照各自有日期 | F：最新T86日可為10/22，但完整歷史／連買／異常並未因此完成；股數、有效率U | 單日T86不能生成10/20日資金座標或連買。既有程式保留dated replay及完整度，需逐產品核對，不能用全站「最新」一個日期代替 |

## 2. 實際全鏈路與重複取數位置

### 正式路徑（與legacy區分）

Unlocked首頁／API → [worker/index.ts](../worker/index.ts) → [source-product-reader.ts](../lib/source-product-reader.ts) → [market-reader-source.ts](../lib/market-reader-source.ts) → official/native發布資料 → 共用驗證/Resolver → 圖表。

Locked請求 → v32 `locked-request-access.ts`先驗會員／權限 → `locked-v2-market-reader.ts`私有傳輸＋精確站點/路徑/時效/nonce HMAC → 同一Source publishedMarketResource → 回應簽章驗證 → 共用分析/圖表。Locked Reader key包括resource/symbol/options，before/dates/timeframe均傳遞；10秒cache、16秒timeout、30秒錯誤cooldown。沒有正式證據顯示本輪是HMAC把OTCChange丟掉，不能把Source資料不足歸咎會員。

[source-reader-runtime.ts](../lib/source-reader-runtime.ts)把Source DB限制為SELECT，Writer另有scope；隱藏MARKET_REMOTE_*並禁止waitUntil。因此舊remote Reader程式／Secret仍存在，不代表現行架構仍依賴外部Worker。舊Next API、marketSourceProxy、舊Yahoo分鐘程式也不能因檔案存在而判為正式可達路徑。

### 已有共享與尚未共享

- **已有**：officialOnline按kind/market合併同isolate請求；heatmap、quote、flow均可用同一市場日結果。officialInstitutionalPage的dayCache是按市場/日期跨股票共享，並非每股票都必然全市場下載。Locked不維護另一份市場資料庫。
- **重複可能C**：data-status每次查四個dataset，即使使用者只需一檔報價；stock/secondary/history/diagnostics又各自hydrate。最新T86的officialOnline與歷史分頁officialDay是兩個cache入口；同日URL/任務並未完全合併。
- **明確多入口C**：officialHistoryReadthrough、onlineHistory、officialGapBasis均可取得STOCK_DAY月資料，分別使用不同Map或officialPublicRead，key/TTL/timeout不同，無單一symbol/month已驗證物件。缺口另取兩個月；跨月歷史可再取四個月。
- **跨isolateC**：Map pending與nonce都是isolate-local，edge cache不是互斥鎖；冷啟動仍可能重抓。沒有跨isolate exactly-once保證，不把單次cache命中當永久解決。
- **前端C**：[native-market-refresh-client.ts](../lib/native-market-refresh-client.ts)呼叫的是/api/data-status，不是持久化Writer job；只看頂層errorCode就發publication-changed事件，子dataset失敗或版本未變也可能引發其他API重讀。不能稱此事件為新快照已保存。
- **快取風險C/U**：[stock-client-cache.ts](../lib/stock-client-cache.ts)的摘要驗證允許quote-only，但stale分支直接用data.bars.map；若缺bars可例外。目前未取得正式該形狀payload，不列已證實線上根因。亦需核對新quoteDate不被相同priceDataDate的舊摘要覆蓋。

## 3. 兩個長期故障的分層判定

### A. OTC Change與226chunks

F：D1索引只有`official-price-day:TPEx:2026-10-08`，完整指標記錄226chunks；不是868筆10/22原始回應。`trusted_market_snapshot_records`先前唯讀結果0行。完整raw Change僅找到三檔10/22摘錄；副本hash相同不能增加母體。

C：`readStoredSnapshot`原本可以依key SELECT chunks、按chunk_index連接、核對expected count後JSON.parse，這是唯讀重組能力。但目前native資料工具只有25行順序頁、無key predicate，沒有可直接執行該內部函式的受支援authenticated HTTP入口。未讀齊226個指定chunks，因此U：內容、OHLCV筆數、Change保存與checksum；不是已證實資料不存在或毀損。未用會再抓失敗上游的heatmap入口冒充snapshot export。

C：正式normalizeOtcMarket清空previousClose/date/change/percent；priceIntegrity再次要求前日日期；liveQuote驗證同樣拒絕未定日前收。保存的官方Change沒有進入正式圖表口徑。heatmapTone(null)灰色是保護，不應移除。

可重用：舊TPEx日快照在完整唯讀重組後，可按其真實10/08日期驗證；三檔10/22樣本可回放候選0/3→3/3，但不是全市場覆蓋。候選2dbb97c/f88a9ca不能修復HTTP302、補出未保存Change或保證最新全市場可達。

### B. 還原資料生成與顯示

| 股票 | 保存資料F | 公司行動／版本F與限制 | 正式讀取結果 |
|---|---|---|---|
|2330|先前全表盤點0筆；本輪stock:2330索引10/16，無corporate-actions或v2:detail key|沒有完整事件coverage/revision；不能從空紀錄判定「沒有配息」|API接受數／圖表U。資料生成缺口，不是按鈕可修|
|1303|265筆，2025/09/08～2026/10/13；raw stock key10/16|原生D1單chunk紀錄7/08 before166.5、after165.7、factor0.9951951951951952，FinMind/Yahoo兩個同日事件；revision8af024f143810449fda1f56e1e36b2c55b1e9ae5370184701378a616812ead4e。事件陣列hash吻合保存列；不等於新官方完整性／授權驗證|真實保存raw月資料15根與其中8根精確配對；正式v61拒絕含較早prefix候選，522/bff可保留8根partial。正式API是否正走此失敗形狀仍U|
|6949|258筆至10/14；stock/corporate-actions/v2:detail key均10/14|revision5b1f4806de46ef1961a40cbc5c7ad9b402b2be54458cf9e891d1d59c7d25abe0；因子0.049447443181818186/0.05/1。保存官方TWTB7U證據確認8/27暫停、9/07恢復、20:1面額變更；僅確認該事件，不是所有事件均完整|完整raw配對、正式Reader與手機顯示U|

生成責任C：[v2-data.ts](../lib/v2-data.ts) `actionsFor → corporateSeries → persistPrices → refreshAdjusted`，寫adjusted_price_history與公司行動/detail快照；調整OHLC而不改volume。legacy persistedHistory(build=true)才會建立。正式Worker攔截history走publishedMarketResource，不呼叫legacy build；原生Updater目前也只允許price/institutional四項，不含adjusted表。因此「啟用一般Writer」不是2330還原回補方案。

分類：2330=完全缺資料；1303/6949=有保存資料但日期落後；1303另有可重現的 bounded raw-prefix 拒絕；讀取出錯與前端實際模式仍U。不能把這些合稱一個adjusted-window錯誤，也不能無完整公司行動就重算。

## 4. 系統性根因排行榜

| 順位／影響 | 根因與證據 | 事實界線 |
|---|---|---|
|1／全站歷史與日期|線上read-through和D1持久發布沒有閉環：persisted=false；TWSE線上10/22但D1止10/16、stock僅26key|F＋C。不是最新報價HTTP失敗，也不是需要新市場資料庫|
|2／持續每日更新|SOURCE_UPDATER_ENABLED、其Secret及RECOVERY_PROOF均未配置；scheduled()為no-op，既有16/17/19 Automation is_enabled=false|F metadata＋C程式。不是應直接解除的安全缺陷；缺復原證據時禁止寫入正確|
|3／上櫃灰色與查詢|TPEx來源曾302，同時正式Adapter主動清空Change；要分兩個問題處理|F保存HTTP與C可重現映射缺陷。三檔成功不能證明全市場|
|4／還原K|生成程序不在正式讀取/受控更新鏈，2330無資料；1303有期間匹配拒絕|F D1＋C路由。不能宣稱移除60棒門檻就生成資料|
|5／法人長期間|新逐日補讀未落D1、續跑暫存；66市場key含18週末；不同來源舊資料與官方日並存|F索引/第一頁＋C。18週末key是待查資料品質線索，不直接判造假；未讀payload不可確定有效性|
|6／負載與重抓|同股票月K／缺口／分析多入口與多TTL；最新法人與歷史日不同cache；跨isolate無共同鎖|C明確結構；重抓次數與CPU影響U，未以本機測試宣布1102解決|
|7／狀態呈現|一個「更新」事件不保證版本變更或寫入；報價、K、法人、還原、指標各有自己的有效日期|C。可能使使用者誤認功能皆已最新，不應靠改日期遮掩|
|8／15/60分|舊快照、線上API設定、方案與展示權利、歷史筆數是不同門檻|F配置＋U正式結果。新增按鈕不能建立資料|

另：Source既有5項邊界失敗並非本輪新增：4項snapshot寫入測試被SOURCE_DIAGNOSTIC_WRITE_BLOCKED先拒絕／連帶setup null；1項舊Reader測試預期BUILDING而目前回DATA_UNAVAILABLE。它們不證明資料保存防回退已驗收，不應放寬保護使測試變綠。詳細既有對照：上一輪完整唯讀與還原生成報告；本輪未重跑。

## 5. 與成熟產品常見做法的差異

| 能力 | 現有可沿用 | 最小缺口 |
|---|---|---|
|集中取數|Source是唯一市場入口、兩站共用Reader|同市場日／同股票月需共用相同已驗證cache物件，不能每功能各抓|
|批次與限流|原生25-row checkpoint、scope lease、deadline/查詢預算；法人4日頁|正式更新條件未成立；讀頁與寫批次不能混稱已有持續更新|
|可信快取|isolate/edge/SWR、root與日期驗證、錯誤cooldown|冷isolate重抓；市場版本、歷史月、公司行動版本缺一致失效策略；cache不能代替持久層|
|歷史增量|nativeHistory、onlineHistory會核對中間日和quote一致|多為response-only，未成為可重用已發布歷史；缺日與有效日期應共同驅動回補|
|功能共用|日週月、periods、Source/HMAC共用|最新日T86不等於60日；同日price join保護應保留，無法用單日補出異常與連買|
|公司行動修訂|事件陣列hash、adjusted表、OHLC/volume對照|正式事件coverage、授權、重算job、版本原子發布與失敗復原未完整驗收|
|失敗保留|isolate可留最近可信值，D1回退與灰色/partial標記已有|不同cache生命週期和legacy metadata可能給不同日期；需要可追溯各dataset狀態，不能全頁單一「更新完成」|
|可驗收性|安全Worker日誌及read-only storage工具|最多100日志／無完整filter-export/原生任意GET執行能力，限制真實端到端驗證。摘要不是原始資料|

## 6. 最多三階段的可執行改善計畫（本輪不執行）

### P0：不增加來源，先恢復已有可信資料的讀取與顯示

| 順序／效果 | 最少既有檔案 | Migration／金鑰設定／會員HMAC | 真實驗收與風險／回退 |
|---|---|---|---|
|P0-1：1303可見期間還原K；不再整段拒絕|沿用522389c/bff5afb的lib/adjusted-window.ts與對應真實fixture/測試；不重寫圖表|無migration、無新key、無DB寫入；HMAC/member不改|先核對正式API raw/adjusted/revision；已保存8根可逐值驗證，更多根數須實測。raw/adjusted日週月/volume/partial；風險為截錯錨點，必須保留原末端factor1與配對檢查。回退同一正式v61/v32，不動資料|
|P0-2：OTC現有可信Change不再遺失|沿用2dbb97c/f88a9ca：official-change-reference、otc-market-adapter、data-integrity、live-market；Source另official-online-market、tpex-quote-history|無migration、無新key、不改會員HMAC；只讀行情|先完整唯讀重組既有226chunks，或取得已保存完整同日raw回應，分清哪些有原始Change；不能把標準化空欄補回。全市場母體、失敗分布、特殊價樣本具備才發版。回退候選及cache namespace，恢復未知灰而非偽造紅綠|
|P0-3：減少無變更重讀、避免舊摘要覆蓋|native-market-refresh-client.ts、stock-client-cache.ts；必要時stock-analysis-data.ts統一狀態，不改演算法|無migration/key；private payload不跨會員保存；HMAC不改|使用已存TWSE正常日/錯誤metadata比較；子來源全失敗、同版本快取命中不能宣稱新發布；quoteDate/historyDate分開，quote-only無bars不例外。風險漏刷新，版本改變仍須更新；回退前端模組|

P0-2的完整唯讀輸入是明確外部能力門檻，不以重新打302或新診斷繞過；P0-1不等待OTC供應商。

### P1：整理原Sites更新、cache與增量歷史（不新增服務）

| 順序／效果 | 最少檔案 | Migration／設定／權限 | 驗收、風險與回退 |
|---|---|---|---|
|P1-1：同一月／市場日共享已驗證資料|official-public-read.ts、official-history-readthrough.ts、official-online-market.ts、official-gap-basis.ts、official-institutional-page.ts|先cache-only不需migration/key；不改會員/HMAC；若加入DBlease需另行正式寫入批准|以保存TWSE月K及T86回應計數，證明同key一份任務/版本；日期、量單位、錯誤cache仍獨立。跨isolate保證需實測，不能僅Map測試。回退cache版本；不刪舊可信資料|
|P1-2：TWSE官方日與法人歷史受控持久化閉環|source-update-host.ts、source-update-context.ts、source-update-cycle.ts、premium-data-update.ts、native-published-reader.ts、native-market-refresh-client.ts|優先沿用現有表，初步無migration；需要既有Source D1實際備份/隔離還原證據，SOURCE_UPDATER_ENABLED/SECRET/RECOVERY_PROOF及正式寫入批准；設定需安全方式，非Reader key；會員/HMAC保持隔離|單日少批、失敗不換舊指標、lease/checkpoint重入、成功逐行/日期/摘要對帳、Reader讀回再更新畫面。現行cycle標明continuesAfterClose=false，scheduled no-op；未驗可靠原生執行前不得稱每日自動。回退先停新增工作、關寫入旗標、保留舊發布指標；程式回退不等於DB還原|
|P1-3：法人有效交易日及公司行動job責任分清|official-institutional-page.ts、institutional-history-client.ts、institutional-history-store.ts、institutional-periods.ts；還原另v2-data.ts、timeframes.ts、dataset-publication.ts|先只讀驗證既有欄位無migration；公司行動/adjusted不在目前Writer範圍，不能借price權限寫；若需要版本索引變更再單獨提migration，不能默認准許|逐一檢查66日期payload，週末/休市不算有效日；原始股數精確加總、60獨立日、10/20/30集合正確；2330必須完整合法事件覆蓋後才生成。新revision需全批驗證與原子發布方案；失敗保留舊revision。無證據前不寫、不恢復排程|

既有原生Automation是否恢復必須另行批准，且先證明任務契約會安全續跑，不能新建外部行情更新系統。原Sites D1可恢復性目前未有可驗證證據；先前獨立測試D1的備份不能替代。

### P2：只有真正缺少的資料才評估授權Provider

| 缺口 | 只在原架構的最小接點 | 設定／Migration／會員影響 | 進入條件與回退 |
|---|---|---|---|
|完整可合法顯示的OTC日/歷史/法人|otc-market-adapter.ts、official-online-market.ts、tpex-quote-history.ts、institutional-tpex-history.ts|依實際權利才需後端Secret；不需第二DB，migration未必需；Locked仍只走Source HMAC|先取得server-side、展示/商用、Source→Locked、cache/保存權利；完整母體實測。正式行情、法人可分來源但不能混日期。回退來源旗標與原來源/partial，不批量逐檔規避方案限制|
|2330等完整合法公司行動|v2-data.ts的actionsFor來源段及現有調整版本鏈|可能需合法授權/key，不預設要買；寫入仍屬P1獨立批准；會員不變|完整事件期間/修訂/除權息減資分割可核對；不能從價格跳空或單一事件推定完整。回退前revision，未核對權利不呼叫|
|真實15/60分OHLCV|published-intraday-reader.ts、fugle-60m.ts、intraday-live-gate.ts|已存在Secret不等於權利；可能需方案/設定，未評估前不購買；不新增Worker/DB|實際timeframe、盤中時間戳、股數/張數、足夠歷史及展示權利；失敗不拖垮日週月K；回退published-only/明確不可用，不由日K造分鐘K|

能直接改善而不需要新Provider：1303舊有效還原期間、OTC已存在Change的保留、共享月資料cache、有效交易日集合、狀態及刷新事件。不能僅靠程式補出：未取得的完整OTC資料、缺失的公司行動證據、未授權或無歷史量的分鐘資料。

## 7. 下一輪最值得執行的單一任務

**1303已存還原期間正式讀通與圖表顯示，沿用522389c/bff5afb，不做2330生成、不等OTC來源。**

理由：已有265筆保存資料、可核對的事件revision與8根官方raw逐值配對；只動一個共用驗證模組，無DB寫入、新key或Provider，最快能恢復一項可信可見功能。不是宣稱2330一起恢復。

驗收門檻：
1. 以受支援的已授權正式Source `/api/stock?history=1&adjusted=1&id=1303` 記錄raw/adjusted根數、期間、revision與精確拒絕碼。此一般TWSE讀路徑可能做官方月查詢，不得轉成不受限dump或聲稱無上游HTTP。
2. 至少已核對8根可見期間逐值正確；若正式raw覆蓋完整保存區間可更多，但不可硬寫265成功。末端錨點、成交量、內部日期、版本均通過，10/13之後不能憑空補還原。
3. Source與登入Locked的同版本期間/值一致，raw→adjusted→raw，日週月、價格軸/均線、缺口口徑與手機拖拉維持正常。
4. 2330無調整資料明確不可用；不以raw fallback成功代替。零正式寫入、無會員資料或額度誤扣。
5. 缺受支援正式HTTP/手機驗收能力時保持PENDING，不靠Build／候選Commit就發布。本輪不要求擁有者反覆測試。

## 8. 本輪交付與停止點

本輪新增內容只有本報告及公開市場metadata／保存事件附件。沒有修改程式、測試、schema或環境，沒有Build/新供應商探測，也沒有發布。原始資料／模型合法性仍依各dataset分開驗證。

保留網址與部署：
- [Unlocked v61 / Revision23](https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/)，Deployment `appgdep_6ade8f4b6c9c81919a1f7ce6df3bee25`。
- [Locked v32](https://stock-lens-deployment-probe.jacky-peggy-6679.chatgpt.site/)，Deployment `appgdep_6adce9771f9c8191a5f647ea0152c505`。

STOP，不部署。
