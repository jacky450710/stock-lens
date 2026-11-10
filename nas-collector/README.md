v0.3.6 最新修正：[歷史Generation發布驗收與每日時效分流](evidence/v0.3.6-retained-acceptance/README.md)。

v0.3.6 遠端兩階段核對與正式驗收：[同一支腳本操作說明](daily-publisher/ACCEPTANCE.md)。

最新整合：TPEx全數值空值處理與驗收請讀 [nullable fields](evidence/v0.3.6-nullable-fields/README.md)。

空開盤價與16檔差額修正：[最新說明及日期限制](evidence/v0.3.6-quote-reconciliation/README.md)。

10/23 分鐘K缺口修正及當日行情攔截說明：[驗收證據](evidence/v0.3.6-closure-gap/README.md)。

目前更新：v0.3.6 安全發布補強，請先讀 [一次實機驗收與容量策略](daily-publisher/ACCEPTANCE.md)。

# Stock Lens NAS Collector v0.3.6

DS920+（Intel x86-64）獨立 Python／SQLite 採集模組。所有程式、容器設定與執行資料都在 `nas-collector/`，**不呼叫 Sites Save／Deploy、不操作正式 D1、會員、HMAC 或 Writer，R2同步預設關閉，可由Owner設定啟用**。

v0.1／v0.2 原始 ZIP 未提供，因此本版是完整獨立交付，不是已驗證的舊 SQLite 原地升級。請保留舊版本與資料，使用新的 `data/stock-lens-v03.sqlite3`。程式遇到非 v0.3 schema 的既有資料庫會停止，不自動 migration、不覆寫舊表。

## v0.3.6：v0.3.4原地修復／Cloud Sync候選

本輪沿用NAS→既有Cloud Sync→私人R2，不需要Token，不更改掛載、不初始化新資料庫。已加入TWSE 10/23官方公告；TPEx官方證據未留存，維持明確缺口，不擅自從其交易日分母排除。Universe採30秒／最多3次有限重試及驗證過的STALE_MASTER備援，歷史資料只增量保存。每日行情與60日法人完整性分開判斷，Cloud Sync用獨立版本命名空間與整批驗Hash讀取協定。

**先讀 [一次性修復、證據缺口與NAS更新步驟](REPAIR-v0.3.6.md)。** 唯一新入口為daily-publisher/daily_publish_v036.sh，預設preview；未取得原daily_publish.sh，未覆寫它，未啟用DSM排程或改正式網站。過去版本R2 SDK設定不適用本輪Cloud Sync入口。

## v0.3.5：boto3自動R2同步與個股60日法人輸出

只需在原config.json合併r2_enabled與ACCOUNT_ID／ACCESS_KEY／SECRET_KEY／BUCKET_NAME，每次run或export產檔後由Python自動上傳與讀回核對，不需要rclone或人工generationId。全名冊個股歷史依市場／代號前兩碼自動分片，包含逐日法人、3/5/10/20/30/60日股數／張數與缺日；保留真實部分資料，不能填假零冒充完整。

**更新檔案為main.py、requirements.txt與docker-compose.yml，必須重新建置image至0.3.5。** 保留NAS自己的config.json、sectors.json與data。詳細設定、滑鼠操作、資料結構及驗收見 [v0.3.5 自動R2說明](R2-AUTO-SYNC-v0.3.5.md)。

以下各版章節保留歷史背景；舊版「R2尚未實作」描述已由v0.3.5取代。網站端Adapter仍未部署。

## v0.3.4：修復NAS的HOLIDAY_RESPONSE_YEAR_MISMATCH

官方歷史日曆使用 `date=YYYY0101`；`queryYear`會被忽略而回傳當年。本版改用正確參數，依每筆日期分年／去重；下載失敗時可用內建、已留存官方原文與Hash的2025／2026年度快照，清楚標示備援來源。`status`同時產出 `data/status.json`。

詳見 [修正證據、測試與DS920+滑鼠更新步驟](CALENDAR-FIX-v0.3.4.md)。只需更新main.py與Compose image tag並重新建置，保留NAS自己的config.json、sectors.json與data，不變更容器環境。

## v0.3.3 更新背景（年度解析由v0.3.4取代）

- 年度日曆保存原文與去重紀錄；v0.3.4以完整日期分年，混年回應可共用原始Hash，但各分區Hash必須一致。舊版未留存年度證據的 `calendar.json` 會要求重建，不能繼續信任舊檔。
- 新增 `reconcile`，以同一日期名冊／行情逐檔輸出 `TRADING`、`NO_TRADE`、`SUSPENDED`、`NOT_YET_LISTED`、`FETCH_FAILED`。只有已設定且成功驗證的官方停牌事件才能標記 SUSPENDED；目前未確認官方停牌 JSON 端點及欄位對應，預設不猜測，未解釋差額保留 PARTIAL_EVIDENCE。
- `status` 逐日重新核對 SQLite、原始回應 Hash、來源日期、股數單位與合計；列出每股實際／缺漏交易日、張數與來源。`--symbols all` 可檢查全名冊，輸出較大；市場摘要的 `stocksWith60VerifiedDays` 才是個股60日完整數，不能以60份市場報表替代。
- 原始證據遺失或損壞的報表會重新納入有界補讀；保留SQLite與checkpoint，不清空資料、不填零。

詳見 [v0.3.3 驗收與限制](QUALITY-v0.3.3.md) 與 [DS920+ 滑鼠更新步驟](UPDATE-v0.3.3-DS920.md)。以下 v0.3.2／0.3.1 章節為歷史修正背景，不代表本版已在NAS完成實機驗收。

## v0.3.2 NAS實機診斷修正

Owner日誌證實容器已啟動、OOMKilled=false，失敗為子工作資料驗證後的ExitCode1，不是Docker建置失敗。最新日誌中名冊TWSE1058／TPEx897，雙市場法人報表已累積16/60日；個股紀錄與市場報表覆蓋仍分開計算。

- 單筆普通股價格／成交量欄位無效時，隔離該筆並列出symbol、field、valuePreview及原因，不再讓一筆`INVALID_NUMBER`中斷其他有效行情。日期錯配、重複代號仍嚴格拒絕；80%行情發布門檻與舊完整快照保護維持。
- 分鐘K先辨識空值占位。休市日空值／零量占位略過；有正成交量的有效K卻與日曆衝突時隔離並列出確切日期及closureEvidence，保留其他開盤日的有效K，整體標成部分資料。**不因Yahoo資料就偷偷修改官方／Owner日曆**。
- 個別無效OHLCV隔離且列入缺口，時區、股票身分、時間戳順序、重複資料仍嚴格驗證。全部無效依然失敗，沒有製造價格或補零。
- `status`新增minuteValidation，顯示各股／週期最近一次分鐘K驗證與calendarConflicts。若還有日期爭議，可從此取得實際觸發日期，而非只看到BAR_ON_CLOSED_DAY。

更新保留config.json、sectors.json、整個data/，重新建置image後執行run即可。SQLite schema不變、不清除16日進度、不更動Sites／Writer／R2。詳見`NAS-RUNTIME-FIX-v0.3.2.md`。

## v0.3.1 編碼修正

修正ISIN清單在Content-Type未標明Big5、標成CP950或誤標UTF-8時崩潰的問題：先嚴格UTF-8（含BOM），失敗後依序CP950／Big5，最後以CP950 replacement保留可讀文本。解碼替換若影響股票名稱、代號或CFI等關鍵欄位，仍拒絕該次清單並保留舊檔，不將亂碼資料發布成功。一般註解中的壞位元不會直接造成UnicodeDecodeError。相同解碼器亦用於官方網路JSON，JSON若含替換字元不予入庫。

`data/universe.decode.json`會保存各市場的encoding、declaredCharset、replacementCount、筆數與原始Hash。`universe.json`仍是相同陣列格式，原有backfill／status可直接沿用；無SQLite schema變更。

更新時保留自己的`config.json`、`sectors.json`及整個`data/`。替換v0.3.1程式後請重新建置容器（程式在image裡，不是只重啟就更新）：

```sh
docker compose build collector
docker compose run --rm collector universe
docker compose run --rm collector backfill --max-days 16
docker compose run --rm collector status --symbols 2330,6173,6274
```

先檢查universe輸出的byMarket與sourceDecoding；不必刪SQLite或清空checkpoint。編碼修正不保證上游連線、全市場筆數或60日回補已在NAS實測完成。

## 功能與資料口徑

- **普通股識別**：從 TWSE ISIN 官方名冊的上市／上櫃頁面取得代號、名稱、市場及 CFI；四碼且 CFI 以 `ES` 開頭才納入。四碼本身不足以證明是普通股。TPEx 最新總表依該名冊過濾，排除權證、債券、ETF、特別股等。實際檔數由名冊與來源日期決定，不硬湊800／930，也不把選股清單稱作全市場。
- **交易日**：載入當年與前一年官方開休市表，明確排除週末、國定休市與有證據的臨時休市。開始／最後交易日不是休市。預設16:30前以更早完成交易日為目標；週六、週日回到最近完成交易日。以台北時間計算，2026/11/08應回到2026/11/06。
- v0.3.3 起，`owner-confirmed` 與沒有官方公告原文 Hash／明確審閱日期範圍的臨時休市標記一律隔離，**不套用到交易日序列**。範例設定不再預先排除10/23；它是否真的休市仍需官方公告證據。空表、stat非OK、逾時或403不能證明休市。跨到未載入年度會停止。
- **法人回補**：每個市場每個交易日只取一次全市場報表，篩出普通股，驗證日期、欄位、重複代號、整數股數、買賣及合計對帳後，以單一SQLite交易保存整日；TWSE、TPEx獨立進度。逐日資料至少涵蓋當期普通股名冊80%才保存成功checkpoint，避免截斷的一筆報表被當成全市場；這是異常檢查門檻，並非個股100%覆蓋證明。每日內容Hash、原始Hash、來源URL、筆數、revision與失敗checkpoint均保留。同內容重跑冪等；修訂保留新版revision。
- 預設每輪最多8個「市場×交易日」請求，可設1～16。成功日期不重抓，暫時失敗日期60秒後再試，並繼續其他日期／市場；401／403／429對同市場停止當輪並冷卻1小時，避免逐日重打。用DSM排程再次執行即可續跑，沒有隱藏背景程序或無限重試。
- **60/60有兩層**：60份市場報表保存完成，不代表每一檔股票都有60筆。`status`另外顯示個股3／5／10／20／30／60日實際筆數與缺日；報表未列出某股票不擅自填零，也不把資料不足標成完整。
- SQLite均以**股**保存法人淨額，前端顯示張時除1000。TWSE保留外資不含外資自營商及外資自營商兩個原始值，`foreign`為兩者合計，與投信、自營商可對回官方總計；TPEx依其報表口徑另標示basis，不把兩市場的分類差異藏起來。沒有從淨額捏造買進／賣出總額。
- **分鐘K**：Yahoo15m／30m／60m為個別查詢，核對代號`.TW`／`.TWO`、Asia/Taipei、時間順序、重複、09:00～13:30交易時段、OHLCV與缺口。13:00的60m最後一根只涵蓋30分鐘；盤中尚未完成K不存成完成K，隔夜／假日不算缺口。空值／缺時段記錄缺口，不插補價格。此版只處理一般交易時段；若來源另含13:30後定價交易，不混入本序列。
- `aggregate`從已驗證15m產生30／60m；缺子K就不產生該聚合K。原生Yahoo30／60m與本地聚合分表保存，避免口徑互相覆寫。Yahoo歷史可取期間依供應商限制，本版預設1個月分鐘資料，**不保證一年分鐘K**，也不把Yahoo quote價格稱為已驗證的總報酬還原價。
- **行情快照**：TWSE MI_INDEX與TPEx每日收盤OpenAPI各自抓取、各自保留日期。新快照至少達名冊80%才供匯出（可調整）；殘缺新日不取代前一完整基底，同日小批資料也不覆蓋既有較大快照。80%是發布覆蓋門檻，仍顯示partial，不宣稱全市場100%。無成交、漲跌特殊符號與來源不足均保留原因，不做假價格。
- **泡泡圖JSON**：從SQLite法人股數與最近可取得收盤價計算估算金額，近5日與前5日比較動能；資料不齊時不產生假的加速度。`sectors.example.json`為3組可選研究板塊（電源、晶圓代工、記憶體），可編輯為自己的明確成分股名單，不自動混池、不視為官方互斥分類。

## 一、DS920+首次安裝

在NAS的Stock Lens Repository根目錄更新至本次Commit，進入本目錄，例如：

```sh
cd /volume1/docker/stock-lens/nas-collector
cp config.example.json config.json
cp sectors.example.json sectors.json
mkdir -p data
```

預設容器UID1026／GID100。請先核對自己的NAS帳號UID／GID，必要時在本目錄建立`.env`（不提交Git）：

```text
PUID=1026
PGID=100
```

在DSM「共用資料夾／權限」給該帳號本目錄`data/`的讀寫權；不要使用`chmod777`。Docker掛載本地`config.json`、`sectors.json`為唯讀，只有`data/`可寫。Container Manager「專案」可選本目錄的`docker-compose.yml`建置；或由有Docker操作權限的NAS終端機執行：

```sh
docker compose config --quiet
docker compose build collector
docker compose run --rm collector calendar
docker compose run --rm collector universe
docker compose run --rm collector run
```

`run`為**一次性前景工作**，完成後容器退出是正常行為，不要設定always restart。它會在必要時更新日曆／名冊，取得雙市場行情、有限法人回補、設定的個股分鐘K及聚合，最後輸出JSON與狀態。某來源失敗會保留已成功市場及舊資料，`run_status.json`列出子步驟退出碼；不以整個工作完成代表所有功能資料已滿。

日曆／名冊以每日刷新為主；緊急休市公告加入設定後，手動再跑一次`calendar`才會立即生效。

## 二、首次回補60日與查核

```sh
docker compose run --rm collector backfill --max-days 16
docker compose run --rm collector status --symbols 2330,6173,6274
```

雙市場各60交易日總共最多120份報表，全部來源成功時，空資料庫以16份／輪約8輪完成；遇逾時、尚未公布或限流則保留checkpoint，下一輪接續，**不保證8輪內一定滿格**。`max-days`不是單股60次查詢，而是全市場逐日一次，能共用所有股票。

查看輸出：

- `markets.TWSE/TPEx.reportsPresent`是否60，`missingReportDates`有哪些日期。
- `stocks.2330/6173/6274.periods`各期間`availableDays`、`complete`與`missingDates`。
- 只有個股60個已驗證日期全有實際紀錄，才顯示60/60。來源缺資料時不製造數字；查不到某股時先檢查官方名冊、市場、來源原始報表。

## 三、DSM工作排程器

由Owner自行在DSM「控制台→工作排程器→新增→排程的工作→使用者定義的指令碼」設定一次。帳號需具備Docker權限；容器本身仍以設定的非root UID執行。

**每日盤後工作**，台北時間16:45（可每日執行，週末自動回到前交易日）：

```sh
sh /volume1/docker/stock-lens/nas-collector/run.sh run
```

**首次補歷史或有缺口時**，另設每10～15分鐘一次的有限回補工作；滿格後成功日期會跳過，沒有新增上游請求。可在完成初次回補後停用這個較頻繁的排程，保留每日工作：

```sh
sh /volume1/docker/stock-lens/nas-collector/run.sh backfill --max-days 16
```

`run.sh`將輸出寫到`data/collector.log`，10MB後輪替，最多保留3份舊日誌。原始HTTP資料另依Hash留在`data/raw/`，不自動刪除；請用DSM儲存空間警示與自己的保留政策管理。時段資料每天按主鍵增量累積，故SQLite與原始檔長期會增加。

## 四、單獨查分鐘K與聚合

編輯`config.json.minute_symbols`，每個job上限12檔，避免對全市場做無界Yahoo掃描。單股範例：

```sh
docker compose run --rm collector minutes --symbol 6173.TWO --interval 15
docker compose run --rm collector minutes --symbol 6173.TWO --interval 30
docker compose run --rm collector minutes --symbol 6173.TWO --interval 60
docker compose run --rm collector aggregate --symbol 6173.TWO
```

代號必須出現在官方普通股名冊且市場後綴一致。`missingTimestamps`／`incompleteBuckets`非空就是部分資料，不會被自動改成完整。`.TW`與`.TWO`不互相猜測重試；限流／拒絕不輪換IP或憑證。

## 五、SQLite備份與v0.1／v0.2資料保護

```sh
docker compose run --rm collector backup --output /app/data/v03-backup.sqlite3
```

備份目的檔必須尚不存在，利用SQLite backup API取得一致性副本並跑`integrity_check`。這只適用本地v0.3資料庫，**不是Sites D1備份證據，也未宣稱已在你的DS920+完成還原**。建議另用DSM Snapshot／Hyper Backup保存`data/`。

此版沒有舊版SQLite自動匯入／原地migration。不要把`database`指向舊v0.1／v0.2 DB。需要舊資料匯入時先提供非敏感schema與單筆行情／法人欄位，再做明確mapping與隔離對帳。

## 六、JSON契約（v0.3.4及更早版本背景）

`data/`輸出：

```text
data/stock-lens-v03.sqlite3
data/calendar.json
data/universe.json
data/raw/<sha256>.body
data/raw/<sha256>.<request-id>.receipt.json
data/generations/<generationId>/market_latest.json
data/generations/<generationId>/sectors_latest.json
data/latest.json
data/market_latest.json
data/sectors_latest.json
data/run_status.json
```

`latest.json`是同一批快照的**提交點**：含兩個不可變generation檔案的相對路徑與SHA256。正式讀取端應先讀manifest，再驗證兩檔Hash與`generationId`。根目錄兩個固定檔名是便利副本，不能假設兩次檔案rename是跨檔原子交易；直接讀兩個固定網址的前端也必須拒絕不同generation的組合。

所有輸出含schemaVersion、generationId、targetTradeDate、generatedAt及各市場獨立行情／法人日期。價格、百分比與估算金額以十進位**字串**保存，股數為整數；消費端須明確解析及檢查，不能把null當0。

- `market_latest.json.stocks[]`：symbol、name、market、date、OHLC、shares、turnover、reference、changePercent、verification、source、rawHash；`turnover`來自官方成交金額，不以close×volume冒充實際成交額。
- `sectors_latest.json.sectors[]`：明列members、近20日daily、近5日netAmount、與前5日比較的acceleration、covered／total／complete；金額明示為法人淨股數×最近價格的估算，不是交易所公布的資金流入額。

**目前`r2Synced=false`、`sitesAdapterVerified=false`。**這是下一階段R2的版本化準備契約，不是已接入目前Sites API的同名物件；屆時需做adapter與前端讀取驗收。此版沒有R2金鑰、上傳程式、公開NAS服務或Sites設定變更。兩站若要展示資料，仍須核對資料來源網站展示／再提供權利；本次沿用Owner本人非商業研究用途，不推定已取得再散布授權。

## 七、獨立測試與本輪證據

本機或NAS的Python3.12：

```sh
python -m unittest discover -s tests -v
python -m py_compile main.py
sh -n run.sh
```

測試使用隔離暫存SQLite，不讀寫你的既有NAS資料。留存真實官方回放：2026/10/21 TWSE MI_INDEX及T86、2026年官方日曆、2026/10/22 TPEx三檔選取樣本。60日迴圈、分鐘序列與故障情境為明確合成測試；本輪未收到NAS的923檔原始報表，因此沒有宣稱已重驗923檔。留存三檔樣本不能證明全市場800+已驗收，雲端單元測試也不是台灣NAS的網路實測。

實際命令、數量、容器結果與尚待NAS查核條件見`VALIDATION.md`。v0.3不包含自動設定DSM排程或連線至你的NAS；首次上線需在DS920+執行上述命令並查看真實來源日期與coverage。
