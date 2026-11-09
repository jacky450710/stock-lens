# v0.3.6 安全發布補強與一次 NAS 驗收

沿用 DSM、既有 Cloud Sync、私人 `stock-lens-private`，來源固定預設 `/volume1/docker/nas-collector/r2-sync`。不建立上傳服務、不使用R2金鑰、不改Sites或同步設定。本次仍為v0.3.6，使用新Commit辨識，必須重新建置映像。

## 現況及限制

目前沒有本助手可用的NAS檔案／SSH／Container Manager存取能力，也沒有私人R2唯讀工具。不能聲稱已確認實機安裝版本。下列入口在NAS上比對主機main.py與實際容器程式SHA，舊映像／缺檔會直接停止，避免只看版本字串而誤判。

原daily_publish.sh及validate_publish.py已取得並審核：原閘門只看檔案mtime及宣告count；混代、假count、未匹配Hash、未來日期仍可能過關。新版不採用該驗證器，保留原檔不覆寫。當日逐檔行情及股票名冊驗證獨立於60日歷史；FETCH_FAILED未歸因缺口拒絕發布，不能靠1900筆或80%門檻放行。停牌須重新解析官方證據；歷史不足可PARTIAL，不能虛構零值或宣稱914完整。

## 容量及版本保留

- 每輪只交付本輪transfer.tsv白名單JSON、manifest及候選目錄，不複製整個generations。
- 每個Generation預算128MiB；累計最多31個Generation、2GiB，採保守預算帳本，不自動重置。
- 最新候選目錄只保留7個回退描述；**這不等於刪除了R2上的舊物件**。
- NAS同步來源另有數量／容量防線：31個manifest或接近2GiB時停止，交付前NAS需至少2GiB空間。
- 不刪data、SQLite、歷史、舊staging、同步檔或R2物件；超限保留前版並明確失敗。
- 因既有Cloud Sync設定「本地刪除不刪遠端」，只在本地刪舊檔不可能限制R2總容量。本版採硬上限停止，**尚非無限期免維護方案**。
- 長期自動運轉需取得R2官方生命週期／清理策略證據，再只對`nas-v036/generations/`、`nas-v036/manifests/`設定相互一致的保留政策；本輪不修改Bucket或Cloud Sync。未確認前不自動刪除，也不循環覆蓋版本槽位。

## Cloud Sync 亂序與指標

`nas-v036/latest.json`是CANDIDATE_CATALOG_REMOTE_UNCONFIRMED，並非遠端已提交成功收據。現有R2根目錄latest.json不動。讀取者必須驗證整批manifest／Hash／Generation／日期後才採用，否則回退前版已驗證資料。resolve_cloud_release是測試過的參考實作，沒有接入Stock Lens正式網站。

在沒有遠端唯讀核對、或真正採用此協定的Reader之前，無法保證「只有遠端完整Generation才切換正式latest」。單靠Cloud Sync本地複製順序做不到。本輪保持預覽，不能標記REMOTE_VERIFIED或啟用排程。沒有要求新增上傳系統／憑證。

## 原地更新後一次驗收

1. 等現有回補完成，短暫暫停回補；每日排程保持停用。
2. 將ZIP內程式檔合併更新至原目錄，不以刪除後重建的方式取代資料夾。保留config.json、sectors.json、.env、data、r2-sync、既有設定及原腳本。
3. Container Manager原專案→操作→建立，重新建置；同為0.3.6不能只重啟舊容器。
4. 在DSM既有工作設定暫填下面一次驗收指令，僅手動「執行」，不要勾選啟用：

```sh
sh /volume1/docker/nas-collector/daily-publisher/daily_publish_v036.sh --acceptance
```

此入口先檢查主機必要檔、容器main.py SHA與主機是否相同、現存SQLite唯讀PRAGMA quick_check、必要名冊／日曆／板塊檔案、Sites寫入停用；通過才執行正常收集及嚴格預覽驗證。會安全增量補讀，不清空資料。即使本地settings_v036.conf曾設publish，--acceptance仍強制preview。

查看data/installation_report.json（actual容器版本／SHA與檔案檢查）、data/publication_report.json（當日品質、歷史數、missingDates）、data/run_status.json、data/reconciliation.json、data/backfill_status.json。失敗詳細資訊在data/collector.log、data/daily-publisher.log；不輸出密鑰。前置檢查就失敗時不要把前次留下的publication_report當作本輪結果。

NAS預覽成功也不等於私人R2遠端驗收成功。遠端證據及保留策略未完成，應保留排程停用。實機報告無須含config或資料庫，只需上述去密鑰JSON。

## DSM 最終唯一日常指令

```sh
sh /volume1/docker/nas-collector/daily-publisher/daily_publish_v036.sh
```

預設MODE=preview；未完成實機及遠端放行前不要改publish，不啟用15:30排程。NAS驗收完成後可恢復原10分鐘回補排程；若有固定--through舊日期應移除。不能用run || true忽略失敗。
