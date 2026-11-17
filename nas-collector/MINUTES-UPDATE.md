# 既有 v0.3.6 分 K 增量更新

這是現有收集器擴充，並非新專案。未連線 NAS、未啟用／變更 DSM 排程。

將本目錄的 `install-minute-batch.py`、`minute_batch.py` 放到現有 `/volume1/docker/nas-collector/`，執行一次：

```sh
cd /volume1/docker/nas-collector
python3 install-minute-batch.py .
docker compose build collector
sh run.sh minutes-batch
sh run.sh export
```

然後執行原本的每日發布命令（使用原有品質檢核、Cloud Sync、逐檔遠端 SHA 驗證及最後指標切換）。不以單獨 export 宣稱 R2 已更新。既有 daily-publish → run 自動加入 minutes-batch，不另建排程；不改既有 run.sh、掛載、config 或同步設定。

程式備份原 main.py/Dockerfile，僅插入現有流程；若安裝版本錨點不符會在寫入前停止。原 SQLite 不重建、不刪除、不覆寫歷史；新15分資料沿用 save_minutes 增量去重與原始來源雜湊。預設成交值／設定股池前60檔，180秒執行預算，每股間隔至少1秒，429立即停止；保留進度供下次執行。可在既有 config 自選 `minute_active_limit`（1–150）、`minute_batch_max_seconds`、`minute_request_gap_seconds`，非必要。

輸出 `data/minutes_latest.json`、`data/minutes/{market}/{prefix}.json`，並納入原有不可變 Generation、Manifest 與發布雜湊驗證。網站支援根目錄或 nas-v036 已驗證指標的分鐘資料。只輸出有效實際15分棒；60分從09:00開始聚合，13:00–13:30尾盤必須有2根15分棒，缺棒不補值。MA5/10需各滿期；漢堡另需比較3棒以前的MA（至少13根）。狀態見 `data/minute_batch_status.json`。

NAS 首次需檢查 minutes-index.count >0、分片 dataDate 與15/60指標，及原 publication_report 遠端驗證結果。網站以實際日期呈現；活躍股池以外仍沿用既有分K備援，不宣稱全市場分鐘資料已收齊。
