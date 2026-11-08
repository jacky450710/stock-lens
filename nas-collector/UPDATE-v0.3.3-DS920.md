# DS920+ 用滑鼠更新至 v0.3.3

保留目前專案 `stock-lens-nas1` 與路徑 `/volume1/docker/nas-collector`，不用重建專案，不刪除資料庫。

1. 下載本版ZIP，在Mac解壓。開DSM **File Station → docker → nas-collector**。
2. 上傳覆蓋新版 `main.py`、`docker-compose.yml`；Dockerfile／requirements.txt可一併使用套件同名檔，內容未變。**保留NAS自己的 config.json、sectors.json、.env 和整個 data 資料夾**，不要用範例覆蓋自己的設定。
3. 開 **Container Manager → 專案 → stock-lens-nas1**。確認YAML映像名稱為 `stock-lens-nas-collector:0.3.3`。若仍顯示0.3.2，於YAML設定只更新版本並儲存，其他掛載與權限保持原樣。
4. 若工作仍執行，先停止。選 **操作 → 建立**，等待建置完成；只按「重新啟動」不會更新映像內Python。若有重新建立／重建選項，確認使用剛建出的0.3.3映像，不刪data。
5. 按 **啟動** 執行一次。這是一次性採集工作，完成後停止屬正常；是否失敗以退出碼與 `data/run_status.json` 為準，不能只看容器停止。
6. 到File Station的 `data/`，查看 `calendar.json`、`calendar-2025.json`、`calendar-2026.json`、`reconciliation.json`、`run_status.json`。`calendar.json` 應含 `schemaVersion: calendar-v0.3.3` 及兩個不同年度的原文Hash。
7. 既有config中的無公告10/23標記會列在quarantinedClosures，不會偷偷套用。若calendar下載失敗或年度不一致，工作明確停止，先保留錯誤，**不要刪SQLite或改假日日期讓它過關**。

如使用既有DSM排程，可沿用 `run.sh run`。有終端機時的等價驗收命令：

```sh
cd /volume1/docker/nas-collector
docker compose build collector
docker compose run --rm collector calendar
docker compose run --rm collector reconcile
docker compose run --rm collector backfill --max-days 16
docker compose run --rm collector status --symbols 2330,6173,6274
# 全名冊詳細驗收（輸出較大）：
docker compose run --rm collector status --symbols all > data/status-all.json
```

回補仍每輪有界，成功進度保留；不保證首次執行就滿60日。`reconciliation.json` 會先列出真實差額；尚未配置已核對官方停牌清單時，原因保留未確認，不能把17檔自行視為停牌。

若需回退：保留data，將程式與Compose映像退回0.3.2並重新建置；若要恢復舊日曆行為需使用自己的舊calendar備份。0.3.3不自動降級或刪除SQLite。
