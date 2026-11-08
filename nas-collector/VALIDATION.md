# v0.3～v0.3.2 驗收紀錄

v0.3.2目前Python55/55、容器55/55 PASS；處理Owner提供的行情單筆數值錯誤與分鐘K日曆衝突，見`NAS-RUNTIME-FIX-v0.3.2.md`。未宣稱新版已在NAS實測完成，schema未改。

v0.3.1編碼修正目前已通過Python46/46、非root／唯讀／斷網容器46/46；實際容器`/app/data/universe.json`產出與backfill/status的CP950模擬流程亦通過。見`ENCODING-FIX-v0.3.1.md`及`evidence/encoding-*`。以下表格保留初版v0.3的35項基準，不代表本次NAS實機驗收。

| 項目 | 結果 | 實際命令／證據 |
|---|---|---|
| 獨立Python測試 | 35/35 PASS | `python -m unittest discover -s nas-collector/tests -v`；`evidence/python-unittest.txt` |
| 真正容器內測試 | 35/35 PASS | `docker run --rm --network none --read-only --tmpfs /tmp:size=64m,mode=1777 --mount type=bind,source=<test-directory>,target=/app/tests,readonly --entrypoint python stock-lens-nas-collector:0.3.0 -m unittest discover -s /app/tests -v`；`evidence/container-unittest.txt` |
| Docker image建置 | PASS | `docker build -t stock-lens-nas-collector:0.3.0 nas-collector`，amd64、USER1026:100；容器測試為建置後實際執行，非只看Dockerfile |
| Compose設定 | PASS | 複製example設定後，`docker compose -f nas-collector/docker-compose.yml config --quiet` |
| Python語法 | PASS | `python -m py_compile nas-collector/main.py` |
| DSM入口Shell語法 | PASS | `sh -n nas-collector/run.sh` |
| 真實歷史回放 | PASS（有限樣本） | 既有官方2026-10-21 MI_INDEX/T86、官方年度日曆、2026-10-22 TPEx三檔留存原始欄位；Hash見`evidence/fixture-manifest.json` |
| NAS現場TPEx13618→普通股全市場 | NOT_EXECUTED | 本輪未連線到DS920+，沒有取得v0.2原始輸出；不能把三檔留存樣本當成全市場驗收 |
| NAS真實雙市場60/60 | NOT_EXECUTED | 35測試中的多輪60日迴圈為合成報表，實際狀態請在NAS用`status`查看 |
| Yahoo真實15/30/60分鐘連續性 | NOT_EXECUTED | 本輪分鐘資料為合成正反例；保留NAS實測結果待對照，不以隔離容器測試冒充台灣IP成功 |
| R2／Sites變更 | 未執行 | 沒有上傳、Save／Deploy、D1、Secret或Writer操作 |

建置首次曾遇此環境Buildx設定目錄唯讀；改用可寫的`BUILDX_CONFIG`後正常建置，未改Docker registry憑證。首次非root測試亦暴露檔案權限問題，已在Dockerfile明確設定應用檔0644，重新建置並以非root、停用網路、唯讀根目錄跑完35項測試。測試目錄在本環境以唯讀公開fixture副本掛載，不複製任何NAS會員資料或Secrets。

測試覆蓋：CFI與四碼雙重過濾、特殊漲跌／無成交、精確十進位前收、日期錯配、T86與TPEx欄位／分頁／買賣對帳、週末／國定與Owner確認臨時休市、盤後截止時間、未知年度拒絕、雙市場多輪60日checkpoint、失敗日期恢復、403冷卻且不阻擋另一市場、低市場覆蓋拒絕、冪等、交易回滾、未知舊DB保護、舊完整快照保留、JSON同generation／Hash、15/30/60分鐘序列／時區／OHLCV／缺口／未完成K、15→30/60聚合與尾盤短K、本地備份。

此版是可執行獨立候選，不是已在DS920+完成資料回補的宣稱。沒有修改外層Sites／Worker檔案；不需要重跑或重新發布既有Sites專案。
