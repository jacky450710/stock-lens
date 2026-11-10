# v0.3.6：NAS預覽→Cloud Sync→私人R2正式驗收

沿用同一支daily_publish_v036.sh，不另建上傳服務、不使用rclone。所有R2上傳仍由既有Cloud Sync完成；新增Python路徑只有S3 get_object，沒有put/delete。正式站Source／Locked不變，排程不自動啟用。

## 已知狀態

Owner回報NAS安裝SHA一致／SQLite quick_check PASS，mode=preview、PREVIEW_READY、dailyMarketPublishable=true；TWSE60/60、TPEx59/60（10/23公告待證實）、部分11/09 Owner例外、remoteVerified=false。這是Owner實機回報，本助手未登入NAS、未讀私人R2。

TPEx官方首頁本輪網頁工具回傳403；尚未留存10/23官方原始公告。媒體轉述、TWSE公告及無資料回應不能取代TPEx公告，日曆不強制改為休市。取得官方原檔／URL及Hash後才透過既有extra_closures證據機制套用。修正日曆後須重算60個有效日期；若新窗口多出更早日期而SQLite尚無資料，只補該真缺日，不能直接把59改成60或建立休市假記錄。

1589／3714／4534／4804的EXEMPT_OWNER_REVIEW仍僅適用2026-11-09；資料與報告明確保留非官方已驗證狀態，不跨日延續。

## 發布兩階段

1. 主機與容器main.py SHA、既有SQLite及必要檔先核對。
2. 發布驗收模式從最多64個本地保留批次中選最新合法Generation；允許11/10收盤後核對11/09的保留批次，重新檢查該資料日、原始回應、當時名冊、資料值、法人逐日與期間計算及Hash。**不再收集全市場、不跑backfill或minutes**。若較新失敗預覽覆蓋根目錄狀態，仍可驗證舊Generation，根目錄latest／狀態不被回寫。沒有完整原始證據就停止，不以重算檔案Hash掩蓋篡改。
3. 只將本批白名單Generation檔及manifest交給既有r2-sync。暫不交付nas-v036/latest.json。
4. Python用唯讀S3 GET下載每個預期物件的bytes做SHA-256與長度核對；manifest也須相符。只對尚未同步的404及仍為舊內容的合法指標有限等待，最多20輪、每次30秒且有600秒預算；不可變Generation檔的Hash錯誤、403及其他拒絕立即停止；舊指標只等待同步，絕不接受錯誤Hash。既有較新遠端Generation不得倒退覆蓋。
5. 全部Generation物件通過後，才在本機產生pointer.sha256及remote-objects-receipt，經主機Hash核對後把nas-v036/latest.json交給Cloud Sync。
6. 再次GET整批物件及latest指標，全部與本批Hash相符，才將publication_report及remote_verification設remoteVerified=true、state=REMOTE_RELEASE_AND_POINTER_VERIFIED。

步驟4失敗不動舊指標；步驟5後如果指標讀回失敗，狀態為REMOTE_POINTER_NOT_CONFIRMED，不宣稱遠端回退或成功，因Cloud Sync可能已更新指標。舊Generation不刪除。

Cloud Sync仍可能延遲或亂序；本機複製完成不算成功。驗證收據證明讀回當下的整批一致性，不能保證其他寫入者或日後修改不會改掉物件。必須維持唯一發布者；未來Sites Reader仍需驗整批Hash並拒絕倒退，不能僅信任latest。這不是以直接S3上傳或CAS另建發布系統。

R2根目錄原有market_latest.json／sectors_latest.json／latest.json不覆蓋。本次正式指標為**nas-v036/latest.json**，內容指向nas-v036/generations/<gen>/及nas-v036/manifests/<gen>.json。Stock Lens網站尚未接入，不代表會員網站已使用R2。

## 目前外部阻擋與一次準備

Owner已確認目前沒有R2唯讀憑證，因此本輪不能實測遠端；沒有憑證時腳本在交付任何Generation前停止。不要把Cloud Sync的「已同步」或檔案下載到本機冒充自動遠端驗Hash收據。

若要執行正式驗收，依Cloudflare官方文件 https://developers.cloudflare.com/r2/api/tokens/ 建立／取得僅限stock-lens-private的 **Object Read only** S3憑證。這不是新增上傳系統，也不更改Cloud Sync原憑證。金鑰只留NAS，不貼對話、不進Git／ZIP／日誌。

只在原NAS config.json新增以下區塊，不替換其他設定，不改掛載：

```json
"r2_verify": {
  "ACCOUNT_ID": "填入自己的Account ID",
  "ACCESS_KEY": "填入唯讀Access Key ID",
  "SECRET_KEY": "填入唯讀Secret Access Key",
  "BUCKET_NAME": "stock-lens-private"
}
```

r2_enabled維持false；新路徑不會啟用舊SDK上傳。既有SDK依賴已在v0.3.6中，無新增套件。Bucket維持私人。

## 一次正式發布實機驗收

合併更新本版程式，保留config.json／sectors.json／data／SQLite／r2-sync／本機設定。Container Manager原專案重新建置映像，同為v0.3.6不代表只重啟就會載入程式。

確認Cloud Sync既有工作啟動但DSM每日排程仍停用。手動執行唯一一次正式驗收指令：

```sh
sh /volume1/docker/nas-collector/daily-publisher/daily_publish_v036.sh --publish-acceptance
```

這個明確選項會暫時使用publish模式、重驗本地最新合法保留Generation，不改settings_v036.conf、不啟用排程。僅此選項允許歷史資料日；標記acceptanceOnly=true、publicationPurpose=HISTORICAL_RUNTIME_ACCEPTANCE、targetTradeDate為真實日期、currentTradeDate為目前交易日，若兩者不同則currentDailyPublishable=false。dailyMarketPublishable只表示該資料日品質通過，不代表它是今日行情。未來日期仍拒絕，也不能覆蓋R2已有較新交易日。沒有唯讀設定／合法保留批次時停止。上傳仍僅Cloud Sync，根目錄舊快照保留。首次失敗可用同一指令續驗同一Generation，不重跑無效回補、不重複計入容量帳本。

一次檢查以下檔案即可：

- installation_report.json：主機／容器SHA及SQLite仍PASS。
- publication_report.json：Generation、targetTradeDate與選中的保留批次相同（可為11/09）；acceptanceOnly及currentDailyPublishable清楚標示驗收用途；history及Owner例外原樣保留；只有完成遠端核對後才remoteVerified=true。
- remote_verification.json：phase=pointer、state=REMOTE_RELEASE_AND_POINTER_VERIFIED、objectsVerified=expectedObjects、generationId與publication相同、sitesChanged=false、uploadPerformedByThisCode=false。
- 失敗原因在data/collector.log、data/daily-publisher.log及remote_verification.json。不要傳config或金鑰。

## DSM每日15:30唯一指令

```sh
sh /volume1/docker/nas-collector/daily-publisher/daily_publish_v036.sh
```

預設preview。唯讀設定及正式實機驗收完成，且Owner決定啟用後，才將NAS既有settings_v036.conf的MODE改publish，再啟用原DSM排程。日常模式仍正常收集、嚴格要求最近已完成交易日，再走相同遠端驗證；不自動啟用歷史驗收放寬。11/09人工例外只對11/09資料有效，不套用11/10。沒有新腳本版本。

容量保護沿用：單代128MiB，累計31代／2GiB，指標保留7代描述，不無限制複製歷史generations，不刪SQLite或歷史。既有Cloud Sync不刪遠端，達上限仍須確認遠端保留策略，不能宣稱已具無限期免維護能力；同一已準備Generation續驗不新增配額。
