# Stock Lens NAS Collector v0.3.5：Python 自動 R2 同步與個股 60 日法人

## 操作只需設定一次

保留目前NAS容器、SQLite、掛載與10分鐘backfill排程。此版新增標準S3 SDK `boto3==1.43.126`；不需要rclone、不需要人工讀取generationId、不新增資料庫或Worker。Dockerfile與容器資源限制不變。

在原本config.json **保留所有既有設定，只新增／修改以下欄位**：

```json
{
  "r2_enabled": true,
  "r2": {
    "ACCOUNT_ID": "你的32碼Cloudflare帳號ID",
    "ACCESS_KEY": "R2 Access Key ID",
    "SECRET_KEY": "R2 Secret Access Key",
    "BUCKET_NAME": "stock-lens-data"
  },
  "sites_write_enabled": false
}
```

這是合併片段，不是完整config.json。Bucket須已存在；程式不建立bucket、不更改公開存取或Cloudflare帳號設定。金鑰使用該bucket限定的 **Object Read & Write**，因為上傳後必須讀回驗證。ACCOUNT_ID為32位十六進位；bucket使用3～63字元小寫英數及連字號。端點由Python組成 `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`，不用再填URL或區域。

預設仍 `r2_enabled: false`；未設定R2時Calendar、Universe、backfill、status等功能照常工作，不建立S3連線。R2金鑰錯誤只影響export的上傳階段，已成功保存的SQLite與本地JSON保留。設定檔只留NAS並維持執行帳號可讀，勿放GitHub或分享含真實金鑰的截圖。

## DS920+ 用滑鼠更新

1. 等當輪回補結束，暫停10分鐘回補排程。
2. File Station → docker → nas-collector，覆蓋新版 **main.py、requirements.txt、docker-compose.yml**。保留自己的 **config.json、sectors.json、.env與整個data/**。
3. 編輯NAS自己的config.json，合併上面R2欄位；不要用config.example.json覆蓋原設定。
4. Container Manager → 專案 → stock-lens-nas1 → **操作 → 建立**，重新建置image。新版標籤應為 `stock-lens-nas-collector:0.3.5`；只重新啟動舊image不會安裝boto3。
5. 建置後啟動一次；既有command=run會依序採集、輸出與自動上傳。工作結束後容器停止屬正常，請看run_status.json與r2_status.json的結果。
6. 恢復原backfill排程。backfill指令只回補SQLite，不會每10分鐘反覆上傳全市場。每次 **run／export** 成功產檔後才同步；每日run排程可沿用。

若尚未有每日run，可於DSM工作排程器設定台北時間每日16:45執行：

```sh
sh /volume1/docker/nas-collector/run.sh run
```

沒有rclone命令，無須手動選generation。手動啟動export也會自動同步：

```sh
cd /volume1/docker/nas-collector
docker compose run --rm collector export
```

## 本地與R2輸出結構

```text
latest.json
market_latest.json                       # 本地便利副本
sectors_latest.json                      # 本地便利副本
institutional_latest.json                # 本地個股歷史索引便利副本
generations/<自動批次ID>/
  market_latest.json
  sectors_latest.json
  institutional_latest.json              # 全名冊索引、60日期序列、報表證據
  institutional/TWSE/23.json              # 23xx上市個股完整歷史
  institutional/TPEx/61.json              # 61xx上櫃個股完整歷史
  ...
r2_status.json                           # 僅本地，不上傳
```

R2只收到 **latest.json及其manifest列出的generation JSON**，不會收到SQLite、data/raw、config、金鑰、日誌、備份、status或對帳檔。`latest.json.files`列出每檔不可變路徑、SHA-256及bytes。

以市場＋代號前兩碼分檔，每片最多100檔。1,955檔×60日的單一JSON規模約30MB；分片讓後續Sites個股查詢只需讀索引與該代號的一片，避免手機／Worker每次載入整份市場歷史。分片數與上傳全由Python自動處理。

`institutional_latest.json`包含：

- `expectedDates`：本批60個真實交易日。
- `count`：名冊股票總數，包括目前無報價或缺法人資料者，不會只輸出有資料的熱門股。
- `reportProofs[market][date]`：官方URL、rawHash、contentHash、revision與重新核驗結果。
- `marketIntegrity`：驗證成功／缺少的市場報表、錯誤及全市場個股覆蓋統計。
- `shards[]`：市場、代號前綴、筆數、路徑、SHA-256及bytes。

各分片的 `stocks[]` 為個股主結構：

```text
symbol / name / market
quote                          最新可用報價，沒有時為null
daily[]                        最多60筆真實來源法人紀錄
  date / foreign / foreignExDealer / foreignDealer
  trust / dealer / total / unit=shares / basis
periods[]                      3、5、10、20、30、60日
  availableDays / complete
  expectedDates / actualDates / missingDates
  foreign / trust / dealer / total       累計股數（有正負）
  lots.foreign / trust / dealer / total  股數除1000的十進位字串
availableDays / complete / missingDates / reason
```

逐日來源證據由日期引用索引的reportProofs，不為每個期間重複保存大量相同證據。TWSE外資與外資自營商拆項、TPEx口徑仍保留。30天只能輸出30天，60日complete=false；來源失敗或未列出的股票不填假零。股票無報價不會令其法人紀錄消失。

## 自動發布與失敗保護

1. 重新核對SQLite資料與原始回應Hash、交易日、欄位、股數及合計；板塊與個股共用該批已驗證資料，損壞或缺原始證據的日期不混入。
2. 完成所有本地generation JSON與Hash，再原子更新本地latest.json。
3. R2啟用時檢查金鑰格式、manifest、所有檔案路徑／大小／Hash及個股分片索引；只允許既定JSON型態。
4. 先讀取遠端latest.json；較舊的資料日期／generation不得覆蓋較新批次。
5. generation檔案以If-None-Match建立，每一檔上傳後GET讀回，串流核對SHA-256。既有不可變物件只有原文相同才可沿用。
6. 全部檔案通過後才用If-Match／If-None-Match條件式寫入遠端latest.json；最後讀回確認，才記錄synced=true。傳輸錯誤與SDK重試造成的提交歧義用讀回確認，不強制覆寫或盲目rollback。
7. 上傳或驗證在commit前失敗，不更新遠端latest。若提交後網路中斷且無法讀回，狀態為COMMIT_OUTCOME_UNKNOWN，不假稱已回退或已成功。下次run／export會自動嘗試新批次。

SDK使用官方S3 endpoint、region=auto、SigV4、path addressing；保留TLS驗證，不設定不支援的S3 ACL。連線5秒／讀取20秒，SDK單次操作最多2次嘗試，上層不無限重試；批次180秒預算在操作與讀取點檢查。run的R2 export子程序給300秒上限，其他採集步驟維持原120秒上限。

R2_STATUS:

- `DISABLED`：功能未啟用，不發送請求。
- `VERIFIED`＋`synced: true`：該批所有物件與遠端manifest讀回驗證成功。
- `FAILED`：查看固定錯誤代碼與stage；不輸出SDK原始exception、簽名URL、Access Key或Secret。
- `CURRENT_POINTER_CHANGED`：並行發布或驗證時遠端已指向其他內容，不覆蓋。
- `COMMIT_OUTCOME_UNKNOWN`：可能已提交但讀回不可確認。

結果保存在data/r2_status.json、status.json的r2.lastSync及run_status.json的r2Synced。不可變行情檔不放「上傳成功」旗標，以免傳輸前就先宣稱成功。run其他步驟若失敗，仍保留各步exitCode；不把R2成功等同整輪資料完整。

## 驗收與限制

- 本地venv及非root／唯讀root／停用網路／384MB容器：124項測試通過。
- 實際boto3＋botocore Stubber驗證request參數；另測試上傳、讀回、403/429類失敗、Hash錯誤、路徑隔離、並行寫入、重試提交歧義與金鑰不外洩。均為離線S3契約測試，**不是實際R2帳號上傳成功證據**。
- 合成1,955檔×60日（117,300筆）在384MB、1 CPU、network none容器進行規模驗收；23個檔案、最大1,617,087 bytes，程序尖峰RSS 142.05 MiB，耗時6.23秒；詳見evidence/v0.3.5/scale-test.txt。
- Docker build、py_compile、shell語法、Compose設定與diff check已執行。雲端測試環境原Docker建置遇到HTTPS代理CA不受信任，依環境指引只在暫時Dockerfile的pip安裝步驟掛載CA；保留TLS驗證，未把CA或該修改放進NAS Dockerfile／image。應用程式與requirements與交付檔案一致。
- SQLite schema、backfill演算法／checkpoint、Calendar、Dockerfile、UID/GID、掛載、資源限制不變；僅requirements新增SDK、Compose升image tag。
- 本輪沒有Owner真實R2金鑰，未建立／修改Cloudflare資源或實際上傳。填妥後以NAS的r2_status.json驗證。
- **沒有修改Sites、Source／Locked或D1。** 網站端仍需要唯讀Adapter：先讀manifest／個股索引，選取對應市場＋前綴分片，驗證generation與Hash後送入既有Reader；不代表網站已自動接好。

回退：先將r2_enabled設false，再恢復0.3.4程式與image；保留config、data與SQLite。只要關閉R2，現有回補即可持續，不需刪除遠端資料或重建資料庫。

官方參考：
- https://developers.cloudflare.com/r2/examples/aws/boto3/
- https://developers.cloudflare.com/r2/api/s3/api/
