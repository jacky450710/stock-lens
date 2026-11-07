# DS920+更新摘要

1. 保留舊v0.1/v0.2目錄與SQLite。選擇新的工作位置，如`/volume1/docker/stock-lens-v03`。
2. 如果NAS已有本Repository的Git clone，可只解出本目錄，避免切換外層Sites程式：

```sh
# 在你已有的stock-lens Git clone執行；不checkout、不merge。
git fetch origin feat/nas-v03-data-pipeline
mkdir -p /volume1/docker/stock-lens-v03
git archive origin/feat/nas-v03-data-pipeline nas-collector | tar -x -C /volume1/docker/stock-lens-v03
```

3. 進入新目錄並建立本機設定：

```sh
cd /volume1/docker/stock-lens-v03/nas-collector
cp config.example.json config.json
cp sectors.example.json sectors.json
mkdir -p data
```

4. 核對NAS帳號UID/GID及`data/`讀寫權，必要時依README設定`.env`。保留`database=data/stock-lens-v03.sqlite3`，不要指向舊DB。
5. 建置、啟動一次及查看實際回補：

```sh
docker compose build collector
docker compose run --rm collector run
docker compose run --rm collector backfill --max-days 16
docker compose run --rm collector status --symbols 2330,6173,6274
```

6. 依README建立每日16:45的`run.sh run`排程；初次回補可另設每10～15分鐘的`run.sh backfill --max-days 16`排程。檢查市場報表與個股覆蓋率，未滿時保留checkpoint接續，不刪DB、不填假零。
7. JSON在`data/market_latest.json`、`data/sectors_latest.json`；跨檔一致性以`data/latest.json`與generation路徑／Hash為準。R2仍關閉。

若日曆／名冊端點拒絕或Yahoo限流，請保留`data/collector.log`與`data/raw/`的遮蔽HTTP紀錄；沒有必要重測Sites或重新部署網站。這版不會自行連線進你的NAS，也沒有修改舊資料。
