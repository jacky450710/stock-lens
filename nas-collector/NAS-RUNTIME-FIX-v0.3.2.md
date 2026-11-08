# v0.3.2：NAS診斷後的定向修正

## 已取得的實機事實

Owner提供的DS920+診斷顯示：映像0.3.1、ExitCode1、OOMKilled=false、Docker State.Error空白；入口Python與run命令已執行，Docker logs有完整程式輸出。config.json／sectors.json為一般檔案，資料掛載存在。不能再把這次問題歸因於沒有建置、必須重啟或缺日誌。

程式層：quotes雙市場INVALID_NUMBER；九組分鐘K均BAR_ON_CLOSED_DAY，後續聚合沒有有效15m。backfill、export及status退出碼0。診斷後段TWSE名冊1058、TPEx897，雙市場報表各16/60；2330與6274各16日、6173為13日。代表既有名冊與法人保存已正常推進，不能清空重做。

原始日誌未記錄觸發INVALID_NUMBER的股票／欄位，也未記錄BAR_ON_CLOSED_DAY日期。本輪沒有取得NAS原始行情／Yahoo response，因此**不宣稱已查出實際哪一欄或哪個休市日有問題**。

## 可重現的程式缺陷與修正

- 每一檔都在同一行情解析迴圈中直接呼叫num；任一普通股數值無法解析，就拋出例外中止整份市場。現在只有該筆數值／OHLCV不合格的股票隔離，列出symbol、field、valuePreview、cause；其餘獨立驗證成功者可繼續。跨日、重複代號仍拒絕全批，低覆蓋門檻仍不發布，不會把--轉0或猜價格。
- 分鐘K在檢查null占位之前就檢查休市日；即使Yahoo提供休市日空值也會中止全部。現在空值與休市日零量占位可辨識，保留其他有效交易日。
- 若休市日卻有合法OHLC與正成交量，不將該日私自改為開盤，也不把它混入已驗證序列；隔離並在calendarConflicts列確切日期、筆數、closureEvidence。其餘有效序列保留，complete=false。需要官方公告／日曆再對帳。
- 單筆錯誤OHLCV隔離並列入rejectedBars與缺口；全部無效仍失敗。身分、時區、interval、時間順序、重複時間戳驗證維持嚴格。一般時段外資料明列排除數量，不混入09:00～13:30。
- status新增minuteValidation，可查看最新的驗證與衝突。SQLite schema未改、16日checkpoint未清、R2關閉、Sites未操作。

## 驗證

- Python：`python -m unittest discover -s nas-collector/tests -v`，55/55 PASS。
- Docker build：`stock-lens-nas-collector:0.3.2` PASS。
- 非root／唯讀root／停用網路容器相同測試：55/55 PASS。
- 既有CP950 universe產檔→backfill→status容器smoke維持PASS。
- py_compile、sh -n、Compose config、git diff --check：PASS。
- 新增9項隔離測試：一筆不合法價格不拖垮其他股、全部不合法拒絕、有價無效不發布、休市空值、休市零量、休市正成交衝突、Owner日曆衝突保留其他日期、全衝突拒絕、盤後額外K排除。
- 原OHLCV錯誤測試改為驗證該筆確實不入庫且整體partial，而不是要求一筆錯誤摧毀整串；身分與重複等拒絕斷言未降低。

此為程式與隔離驗收。Owner的0.3.1診斷是實機證據；修正版0.3.2尚未在Owner NAS重新執行，不能先宣稱最新行情、分鐘K或60/60已恢復。

## 更新與下一步

保留config.json、sectors.json、data/，只覆蓋新版程式與Docker設定，再於Container Manager專案「操作→建立」重新建置、啟動一次。新image標籤應為0.3.2。不要刪資料庫、不必變更UID或再放寬權限，也不必反覆啟動舊image。

來源真的有資料問題時，新版輸出會提供issues／calendarConflicts，供後續精確核對；不要用補零或刪休市日常數遮蔽。
