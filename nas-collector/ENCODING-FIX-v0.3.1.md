# v0.3.1：ISIN CP950／Big5解碼修正

## 根因

原程式僅檢查HTTP Content-Type有無`big5`。沒有charset、標成CP950或錯標UTF-8時，都強制`body.decode('utf-8-sig')`，遇到Big5／CP950中文位元即拋出UnicodeDecodeError。Owner提供的DS920+錯誤與此程式路徑一致；隔離CP950回應已重現舊寫法失敗。

## 修正

- 共用`decode_official_text`：嚴格UTF-8/BOM → CP950 → Big5 → CP950 replacement，過程不重送HTTP請求。
- 記錄實際encoding、宣告charset、fallback與replacementCount；保留原始bytes的Hash，不先轉碼再計Hash。
- ISIN兩市場清單都通過普通股／市場／重複代號驗證後，才原子替換`universe.json`；第二市場失敗不覆蓋舊清單。表格關鍵欄位有損毀字元時拒絕發布，一般HTML註解的壞位元則不阻斷正常表格。
- 新增`universe.decode.json`，方便直接在NAS核對實際回應編碼及兩市場筆數。
- 官方網路JSON也使用相同嚴格退避；結構化JSON含替換字元時拒絕入庫，未放寬日期、數值或資料完整性驗證。
- `universe.json`陣列契約及SQLite schema均不變；Sites／Worker與正式D1完全未變更。

## 實測命令

- `python -m unittest discover -s nas-collector/tests -v`：46/46 PASS，包含原35項及11項編碼／產檔／保留舊清單測試。
- `python -m py_compile nas-collector/main.py`：PASS。
- `sh -n nas-collector/run.sh`：PASS。
- `docker compose -f nas-collector/docker-compose.yml config --quiet`：PASS。
- Docker image `stock-lens-nas-collector:0.3.1` build：PASS。
- 非root1026:100、唯讀root、停用網路容器內相同unittest：46/46 PASS。
- 容器smoke：另以可寫的暫存`/app/data`、CP950模擬兩市場HTTP回應實際產出`/app/data/universe.json`與decode紀錄，再執行backfill及status：PASS。模擬資料僅2檔，不是NAS全市場或官方連線證據。

## DS920+更新

1. 取得v0.3.1新程式包，替換程式／Docker設定；**保留自己的config.json、sectors.json及整個data目錄**，不要刪DB或重建checkpoint。
2. 進入原`nas-collector`目錄：

```sh
docker compose build collector
docker compose run --rm collector universe
docker compose run --rm collector backfill --max-days 16
docker compose run --rm collector status --symbols 2330,6173,6274
```

程式在Docker image內，因此只重啟舊image不會更新。universe成功後查看輸出的`byMarket`及`sourceDecoding`，可確認實際用了CP950／Big5或UTF-8。此次未連線你的NAS；正式筆數與60日覆蓋仍依NAS執行結果判定，沒有以模擬測試宣稱已在DS920+補滿。
