# v0.3.4：NAS 日曆年度錯配修正

## 根因與實際官方證據

v0.3.3把 `queryYear` 當作年度查詢參數，且將回應queryYear、標題與每筆日期強制限定為同一年。官方目前的rwd端點會忽略 `queryYear=2025`／`queryYear=114`，回傳2026；因此前一年無法建立，run安全停止，後續也沒有有效calendar可讀。

2026-11-08在Codex Python環境有界實測（不是NAS／Sites實測）：

|查詢|HTTP|實際回應|
|---|---:|---|
|`/rwd/zh/holidaySchedule/holidaySchedule?response=json&queryYear=2025`|200|2026，27筆|
|同端點 `queryYear=114`|200|2026，27筆|
|同端點 `date=20250101`|200|2025，24筆，標題114年|
|同端點 `date=20260101`|200|2026，27筆，標題115年|

本版改用 `date=YYYY0101`，每年一次請求，不再輪流重試被忽略的queryYear參數。官方來源在不同請求可能仍307；本次使用實際collector HTTP模組執行Calendar時，2025／2026均遇307，隨後使用以下已取得的官方年度原文備援，**CLI退出0並成功建立兩個年度**。這與前面有界請求200是不同請求，完整記錄保留，沒有把307寫成200。

## 修正行為

1. 每筆完整日期（西元或民國年月日）決定所屬年份。回應跨年度時分年選取、去重，不因標題／queryYear過時就整份YEAR_MISMATCH。
2. 只有月／日的紀錄，仍需要回應中一致的年度證據；不得把請求年份硬套在實際2026資料上當2025。
3. 跨年度混合回應可有相同原始SHA-256，這是同一份原文的兩個合法分區。`selectedRowsSha256`、`sourceYears`、`ignoredOtherYearRows`、`duplicateRows`明確記錄分區；同一年重複記錄、分區Hash遭改、日期矛盾或回應total不符仍拒絕。
4. 在main.py內建本次**實際取得的2025與2026完整官方JSON原文**，包括來源、SHA-256、取得時間；不是自行寫假日常數。當該年度下載失敗或回應不含該年時，以相同年度的官方快照備援，標記 `acquisition: BUNDLED_OFFICIAL_SNAPSHOT`、`snapshotRetrievedAt`、`fallbackReason`，不冒充本輪線上成功。
5. 靜態快照只適用2025／2026，不投射至未知年份。臨時休市仍要公告證據；空表、307、403、逾時或Yahoo成交資料都不能自動證明休市。靜態快照不保證涵蓋擷取後公告的臨時變更。
6. `calendar` 保存合併／分年JSON與原始.body。`status`新增原子寫入 `data/status.json`，同時保留既有stdout；`reconcile`維持輸出 `data/reconciliation.json`。
7. Calendar成功後，reconcile／backfill／status沿用相同檔案可連續執行。仍未取得資料的法人日期保持缺日，不捏造0，不以「程式可執行」冒充真實60/60。

## 內建備援原文

|年度|原始筆數|去重後休市日期數（包含週末節日）|SHA-256|
|---|---:|---:|---|
|2025|24|21|`5c85396aa2c0bf45add08a257aa6343aac2d48f9d6bb54da17c7f88fefcb71f8`|
|2026|27|24|`7fefe785ea7155a5004a2eb74486ad865ea5c4b5f02ee0cffbbdacb1ca2ea390`|

來源分別為上表date=20250101／20260101的官方HTTPS端點。原文gzip留在tests/fixtures，正式執行所需原文直接內建main.py，因此不用新增Docker掛載或設定檔，也沒有新增Python依賴。原始取得收據與CLI結果放在 `evidence/v0.3.4/`。

## 驗證

- `python -m unittest discover -s nas-collector/tests -v`：96/96。
- Docker build `stock-lens-nas-collector:0.3.4`。
- 非root／read-only root／network none容器同一測試：96/96。
- 容器CP950 universe → backfill → status smoke：PASS。
- 新增16項測試：正確date參數、官方2025靜態回放、忽略年度參數、歷史逾時、未知年份拒絕、當年獨立備援、混年分區與去重、月日年度推定保護、矛盾日期、截斷回應、分區／備援Hash防竄改、跨年60日序列，以及CLI連續產檔。
- CLI整合測試以2檔明確標示合成個股與法人資料，確認Universe→Calendar→reconcile→backfill→status可串行，兩個JSON內容和stdout一致；不是NAS全市場行情／法人實測。
- `python -m py_compile nas-collector/main.py`、`sh -n nas-collector/run.sh`、Compose config、`git diff --check`。

Dockerfile、SQLite schema、UID/GID、掛載、資源限制與原config keys均不變；Compose僅更新image tag。所有變更限定nas-collector，未修改Sites／Worker／正式D1，未啟用R2。

## DS920+ 滑鼠更新

1. 下載v0.3.4 ZIP解壓，開DSM **File Station → docker → nas-collector**。
2. 覆蓋新版 **main.py、docker-compose.yml**。其他文件／tests可一併更新。**保留自己的config.json、sectors.json、.env與整個data/**；不用新增設定或清空資料庫。
3. **Container Manager → 專案 → stock-lens-nas1**，確認YAML映像為 `stock-lens-nas-collector:0.3.4`。
4. 若工作仍執行先停止，選 **操作 → 建立** 重新建置，完成後 **啟動** 一次；只重新啟動舊image不會載入新main.py。
5. File Station開data，檢查calendar.json／calendar-2025.json／calendar-2026.json、reconciliation.json、status.json與run_status.json。一次性工作結束後容器停止屬正常，請看exitCode，不只看容器狀態。

終端機等價命令（不必改既有路徑）：

```sh
cd /volume1/docker/nas-collector
docker compose build collector
docker compose run --rm collector calendar
docker compose run --rm collector reconcile
docker compose run --rm collector backfill --max-days 16
docker compose run --rm collector status --symbols 2330,6173,6274
```

也可沿用既有run排程。若暫時性法人／分鐘行情錯誤，run仍會繼續執行status；保留各步真實exitCode。首輪不保證60/60，不需刪SQLite／checkpoint重新開始。
