本輪補充：Cloud Sync上傳不變，正式發布新增可選唯讀GET核對；憑證缺失時停止。最新條件與操作以daily-publisher/ACCEPTANCE.md為準，先前證據日誌保留。

# v0.3.6：v0.3.4 NAS 原地修復與 Cloud Sync 發布候選

最新安全發布補強與一次實機驗收請先讀 `daily-publisher/ACCEPTANCE.md`。

本版只更新nas-collector，不操作NAS、不刪data、不初始化替代SQLite、不修改Sites／會員／額度。正式DSM排程仍應停用，先做NAS實機驗收。本版是一次整合交付；開發分支已有v0.3.5的可選SDK，本次Cloud Sync入口不使用SDK、不需要Token，也不更改Cloud Sync設定。

## 已證實與尚未證實

|項目|證據與結論|
|---|---|
|TWSE 2026-10-23|已取得官方公告PDF，HTTP200，明示集中市場全日休市；已按TWSE範圍納入日曆|
|TPEx 2026-10-23|官方頁面HTTP403，只有媒體轉述；未留存符合政策的TPEx原始公告。不能把TWSE公告改標ALL_MARKETS。TPEx仍列明確證據缺口，該日暫停網路補讀，不能從其分母強制刪除|
|NAS 11/09歷史40/60|Owner回報，未讀到NAS SQLite，不能當作本工作環境重算結果|
|原daily_publish.sh|Owner已補交原發布腳本與validate_publish.py，原碼審核完成；仍保留原檔並使用平行v036入口|
|Cloud Sync→私人stock-lens-private|Owner已實測成功。本輪未登入NAS或R2，沒有遠端Hash收據|
|Stock Lens正式網站|未接R2，未修改。本版提供離線可驗證的讀取協定參考，不能冒充網站已完成整批驗證|

TWSE來源：
https://www.twse.com.tw/staticFiles/news/news/tsecnews/8a8216d6a0fa351b01a1638507940202.pdf

SHA-256：`07cdb8663b36ad6a89f4568fd653f6bdb8c2699af60781187c1d8e77279cbd5f`

原PDF、抽取文字及收據在evidence/v0.3.6。程式內建相同原文的壓縮副本，載入會驗Hash，scope固定TWSE，無須NAS重新下載該公告。舊calendar.json升級前留存原檔Hash命名副本，不修改SQLite。未證實Owner註記仍隔離；取得真正TPEx公告後可透過既有extra_closures＋officialAnnouncement（scope=TPEx、URL、sha256、closedDates、reviewedAt與reviewNote）加入，無須再改一版程式。

## 程式修正

### Calendar與分鐘K

- 新增市場範圍：sessions／is_open／completed接受TWSE或TPEx，法人、期間、輸出、分鐘K沿用該市場序列。
- TWSE10/23不在missingDates，不再請求該日T86；窗口往前遞補，不能直接把剩20日減成19日。
- TPEx10/23為OFFICIAL_CLOSURE_EVIDENCE_PENDING；不重複請求它，但不虛構官方休市、不填零、不誤報完整。即使SQLite剛好有60列，也不能跨過這項日曆證據缺口標為complete。
- 15/30/60分K按所屬市場判斷休市；休市空占位不算缺K，與公告衝突的正成交K仍隔離。
- 日曆存marketClosures、noticeEvidence、unresolvedClosures；兩市場都各有官方公告時才形成共同休市。

### Universe逾時與安全備援

- 只為ISIN使用每次30秒連線／讀取總預算，最多3次嘗試，退避1、2秒。
- 僅逾時、連線暫時錯誤及408／500／502／503／504可重試。403、429、憑證錯誤、格式損壞不重試。
- run的Universe子程序給210秒上限，避免原120秒在兩市場有限重試尚未結束前就殺掉程序。
- 成功名冊先重核原始body Hash、CFI、名稱、市場與代號，再保存不可變master-cache。新版metadata含資料Hash／版本／來源日期。
- 網路失敗可使用已驗證本地名冊，保留原asOf並標STALE_MASTER，不能把checkedAt當成來源更新日期。名冊JSON遭改時可回到Hash命名副本；原始證據也壞掉則停止，不信任損壞資料。
- 超過7日的名冊仍保留，但每日發布品質閘門會拒絕。較短的STALE_MASTER可以支援已驗證行情，完整性明確false。

### SQLite與法人回補

- 真正缺日由各市場日曆60日減去當前SQLite已驗證報告重新計算；不依40/60猜測是哪20日。
- 11/09的日曆目標：TWSE為8/11～11/09；TPEx在公告待證實狀態為8/12～11/09且保留10/23缺口。這只是目標序列，不是實際剩餘日期清單。
- 既有法人報告只允許同內容冪等讀回；不刪除／更新歷史列。改版或損壞資料需保留審核，不能自動改寫。新日使用單一交易新增，失敗整批rollback。
- 過去日行情、已完成分鐘K及聚合K亦保留；不同修訂會記錄衝突，不覆寫。當日行情快照仍可依既有流程更新。
- CLI對缺失的資料庫檔明確停止，不會因路徑錯誤建立空庫取代歷史。
- backfill每次最多16個市場×日期、100秒預算，成功進度保留。429立即中止該批並保留冷卻，無高頻重試。
- backfill_status.json新增本次目標、各市場已驗證日數、實際剩餘日期、錯誤與日曆指紋。
- status.json保留每市場expectedDates／remainingDates／sourceFailures，代表個股3/5/10/20/60日完整性與缺日。914標明daily-net-shares口徑，不由淨額編造買進／賣出比例；未具gross資料不宣稱完整914模型PASS。

### 每日行情與歷史完整性分流

- 舊run會在結尾判定失敗之前先export／上傳；新流程先記錄每步結果，關鍵calendar／universe／quotes／reconcile失敗不export、不發布。
- backfill／分鐘K未齊是明確warning，不等同當日兩市場行情失敗。每日可發布需兩市場日期正確、原始回應Hash與解析值逐檔一致、結構正確、覆蓋率達門檻並揭露逐股缺口。
- 真實無成交、已確認停牌、欄位不合格與來源失敗分開；11/09實際差額需NAS最新reconciliation.json，不能用11/06的17檔直接套用或強制排除。
- 每輪都有collectionId，export必須產生這一輪的新generation，不能靠touch舊檔假裝新生成。
- 每日入口以15:30計算目標，不修改你原config的16:30設定；官方當日報表未出就保留舊版。發布模式最多5輪、失敗後等15分鐘，預覽模式只跑一輪。
- Python檔案鎖與主機入口鎖阻止同類每日程序並行，SQLite操作仍受既有鎖保護。

## Cloud Sync 發布一致性

現有路徑完全沿用：`/volume1/docker/nas-collector/r2-sync`，Bucket維持私人、僅上傳本地異動、不隨本機刪除遠端。程式不更改這些設定，也不需要API Token。

預覽成功只寫data/publication_report.json，不碰r2-sync。

NAS驗收與授權後，發布模式：

1. 收集並驗證本輪快照；本地staging在data/publish-staging，該目錄不在Cloud Sync來源內。
2. 產生白名單transfer.tsv，僅允許行情／板塊／法人分片JSON及版本manifest。
3. 主機在Cloud Sync來源以外複製並核對SHA；同一檔案系統原子rename才交付Cloud Sync。
4. 只寫新命名空間，**不覆蓋現有R2根目錄market_latest.json、sectors_latest.json或latest.json**：

```text
r2-sync/nas-v036/
  generations/<generationId>/...json
  manifests/<generationId>.json
  latest.json
```

5. latest.json是候選版本目錄，保留之前版本descriptor及Hash。Cloud Sync可能先傳它、後傳內容；單靠本地順序沒有遠端原子性保證。
6. 讀取端必須先驗manifest，再驗整批檔案Hash、generation與日期，全部通過才切換；新批不齊就回退前一完整版本，全部不齊則保留既有已驗證讀取快取。resolve_cloud_release提供參考實作與亂序測試，**沒有部署到Stock Lens**。
7. 本機完成只標LOCAL_HANDOFF_COMPLETE／REMOTE_NOT_VERIFIED；Cloud Sync「已同步」或本地複製完成不被程式冒充遠端Hash收據。

沒有遠端讀回或採用上述協定的正式Reader時，不能宣稱已實現R2整批正式發布。既有有效根目錄檔案保留，新的私人命名空間為待實機驗證候選。這是現有無Token Cloud Sync架構的實際界線，不要求你更換服務。

## NAS更新：不清空、不重新建立專案

1. 等當輪工作結束，暫停現有10分鐘回補排程；保留DSM15:30排程未啟用。
2. 使用單一ZIP覆蓋本版程式／Dockerfile／Compose／requirements及v036專用腳本。保留自己的config.json、sectors.json、.env、data、r2-sync與原daily_publish.sh。**不能用整個資料夾取代動作刪掉未包含的既有資料。**
3. 新增的入口為daily-publisher/daily_publish_v036.sh，不覆寫已審核的原daily_publish.sh。可選設定只讀settings_v036.conf，避免誤讀舊預覽版設定而意外啟用。
4. Container Manager原專案→操作→建立，重新建置0.3.6後恢復原回補排程。不另建資料庫，不改掛載、UID或Cloud Sync工作。
5. 手動執行下面唯一入口，預設preview；檢查data/publication_report.json、run_status.json、status.json、reconciliation.json、backfill_status.json及daily-publisher.log／collector.log。
6. 確認兩市場日期、STALE_MASTER標記、剩餘日期、缺口原因及R2根目錄舊檔未被改動；TPEx公告缺口仍須補證據。
7. **本輪不啟用排程。** NAS實機通過並再次取得發布授權後，才複製settings_v036.example.conf為settings_v036.conf並把MODE設publish，然後啟用DSM排程。指令本身不用換。

DSM每日15:30最終唯一指令（目前執行仍是預覽）：

```sh
sh /volume1/docker/nas-collector/daily-publisher/daily_publish_v036.sh
```

既有10分鐘backfill排程可沿用；若舊指令固定帶有 `--through 2026-11-06`，應移除固定日期，讓程式跟隨最新有效交易日。不需要手動逐日補20次。剩餘日期以本機報告為準；不得為了60/60而填零或改例外表。

## 驗收界線與證據

本版驗證日誌在evidence/v0.3.6。測試含官方TWSE公告原文驗Hash；其餘網路重試／資料庫／發布規模情境明確使用合成資料或Mock，不能當作NAS行情補齊或R2已上傳證據。

- Python及非root／read-only／network none容器相關測試：首版168項；本次安全發布補強177項（以對應日誌為準）。
- 40→60增量測試確認原40日逐列不變、冪等不新增重複；TPEx未證實日期仍維持不完整。
- 30秒設定、3次重試、退避、403/429不重試、STALE_MASTER與損壞快取拒絕。
- 當日行情成功／歷史不完整分流，失敗不export、舊generation拒絕。
- Cloud Sync亂序、Hash錯誤、回退上一版、主機預覽不複製、原R2根目錄檔不改、不把data設為同步根目錄。
- Docker build、py_compile、shell語法、Compose、diff及憑證不入輸出檔檢查。
- 未讀到NAS SQLite，不能交付真實TWSE／TPEx剩餘20日的已完成宣告；報告將明列Owner reported 40/60與NOT_READ_FROM_NAS。
- 原preview腳本與驗證器已審核；未做NAS／R2實機驗收、未部署Reader、未啟用DSM排程。
