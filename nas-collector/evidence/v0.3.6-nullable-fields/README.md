# TPEx 全數值空值：最終整合修正

基準b6d575b6a2d90fd95b70fdcac1e071dc5c6ef75d。沿用v0.3.6，不改NAS架構、config、run.sh、Docker掛載、SQLite schema、R2／Cloud Sync／Sites。四檔Owner例外仍只適用已確認的2026-11-09，沒有延長日期。

## 根因與修正

Owner NAS回報5檔3085、4305、4406、4530、6512的High也為---。前版只容許Open空值，實作過窄；本版將所有實際解析的數值欄位統一通過quote_number：Open／High／Low／Close／Change／TradingShares／TransactionAmount的---、--、-、—、空字串、JSON null均轉成None／JSON null。

這不是將空值改為0或昨收。日期、股票代號、名冊、來源及Hash仍須符合原契約。不存在的必要欄位、非空亂碼、負數量／金額、已知價格不合理及零成交股數但非零成交值仍拒絕。

- Close有效、O/H/L部分空缺：保留Close與實際價量，缺欄位null並列missingFields、ohlcCompleteness=PARTIAL。
- Close也為空：保留官方日期／來源下的缺價紀錄，verification=OFFICIAL_PRICE_UNAVAILABLE；reconciliation標OFFICIAL_UNAVAILABLE，不標TRADING或NO_TRADE，不計為可用價格。
- 成交股數／金額空值：保留null，不推論零成交；verification=OFFICIAL_PARTIAL_QUOTE（或同時無收盤時OFFICIAL_PRICE_UNAVAILABLE）。
- 只有實際成交股數0且成交值0，才沿用NO_TRADE。原7檔零成交規則不變。
- recordsComplete只表示名冊紀錄都出現；complete在有數值空缺時false。officialAttributionComplete可解釋官方空值，但不代表價格／OHLC完整。
- 發布品質增加priceCoverage、officialUnavailableRows、partialNumericRows；有效價格覆蓋不足仍拒絕。分母只排除明確零成交、已證實停牌／未上市及日期有效的Owner例外；不排除官方缺價紀錄，避免整個市場全null卻靠筆數通過。
- 單獨Open空值的既有紀錄格式保留，避免因說明文字變更而覆寫先前SQLite歷史；不會替換／清空資料庫。
- TWSE明確關閉數值空值容錯，維持其既有嚴格價格契約。

## 驗證

本地 `python -m unittest discover -s nas-collector/tests`：197/197 PASS。容器使用非root、read-only、network none、384MiB及測試專用exec tmpfs，同一套197/197 PASS。合成整合情境包含5檔O/H/L/Change同時---、7檔零成交、4檔11/09例外，串接SQLite→export→品質閘門→白名單staging。這不是NAS行情或遠端R2實測。

所有7個數值欄位逐一替換空值測試；所有欄位同為空時不冒充零交易；完全無可用價格的市場仍被品質閘門拒絕。原兩項使用--當成亂碼的舊測試已改用not-a-number繼續驗證隔離，不刪除隔離斷言。

Docker Build、py_compile、Shell語法、git diff --check均PASS。受管環境Build沿用CA secret，不停用TLS，不變更交付Dockerfile。main.py SHA256 b1d91c95a5943bb805e59b461683bfb076b73742419dacefc62a2e63dd266841。

## 使用

將ZIP內程式合併更新到原nas-collector目錄，保留config.json、sectors.json、.env、data、SQLite、r2-sync與本機設定。重新建置原容器映像，不是只重新啟動。沿用：

```
sh /volume1/docker/nas-collector/daily-publisher/daily_publish_v036.sh --acceptance
```

檢查installation_report.json、reconciliation.json及publication_report.json：5檔不應再因合法---被QUOTE_FIELD_INVALID隔離；若Close本身缺失，應是OFFICIAL_UNAVAILABLE且價格為null。新的未知錯誤仍攔截。尚未登入NAS或私人R2驗證修正版，未啟用排程，不宣稱正式放行。
