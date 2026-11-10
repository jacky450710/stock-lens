# v0.3.6：空開盤價及16檔差額審核

本輪依Owner提供的逐檔分析修正。沒有取得NAS原始reconciliation.json、行情body或登入NAS；不能把以下合成測試宣稱為NAS當日行情已放行。Source／Locked、SQLite schema、Docker掛載、run.sh、Cloud Sync／R2設定均未修改。

## 5檔空開盤價

3085、4305、4406、4530、6512：當成交量為正、官方High/Low/Close均有效且合理，Open為---/--/空值時，保留這筆行情，open=null、missingFields=[open]、ohlcCompleteness=PARTIAL。保留官方收盤價、成交量、成交值、日期、來源與Hash，不用昨收補成開盤價，也不將有成交股數改為零。缺Close、亂碼Open、不合理高低價、負量或零量但非零成交值仍拒絕。TWSE透過明確allow_empty_open=False保持原檢查。

## 4檔Owner審核例外

TWSE1589、3714；TPEx4534、4804：本輪Owner已授權已知差額例外。狀態EXEMPT_OWNER_REVIEW，來源OWNER_RECONCILIATION_REPORT_2026_11_10，officiallyVerified=false，不標成官方SUSPENDED／NO_TRADE、不造價格與成交量。

**日期暫按本輪回報日期2026-11-10，僅當tradeDate完全相同才適用**。已向Owner確認實際報告日期，尚未取得原JSON；若實際資料日為11/09或下一日11/11，不會套用。這是有限日期的操作例外，不是無期限停牌規則。重新有有效報價時正常TRADING優先；官方零成交則NO_TRADE優先；壞行情已隔離的股票不得用例外隱藏。

completeAttribution可以含Owner已審核例外；officialAttributionComplete維持false。accountedCoverage保留官方交易／零成交口徑；reviewedAccountedCoverage另算含Owner例外之審核歸因率。不能把100%審核歸因說成100%官方行情覆蓋。發布quality／manifest會明列ownerExceptions，市場complete仍false。

四檔若要長期自動處理，應由既有官方停牌來源及生效／恢復日期證據取代此單日例外，不得因缺報價永久排除。查得TWSE停止買賣頁、TPEx4804正式公告等線索，但未留存完整原始證據與各股所有有效日期；本版未將搜尋摘要冒充官方停牌收據。

## 7檔零成交

2724、3064、4183、5276、5703、7716、8923：原NO_TRADE分支保留，僅官方成交股數與成交值均0時通過，價格不捏造。

## 測試

- Python及非root／read-only／network none／384MiB容器：同一套191/191 PASS，日誌見本目錄。
- 合成16檔情境串接解析→SQLite→export→嚴格quality→白名單staging：5檔開盤null、7檔零成交、4檔日期限定Owner例外。dailyMarketPublishable=true；historyComplete=false；officialAttributionComplete=false；REMOTE_NOT_VERIFIED。這不是NAS實際行情驗收。
- 日期／市場錯誤、例外過期、未知股票、坏行情不得藉例外過關；恢復報價不被例外吞掉。
- `sh -n nas-collector/daily-publisher/daily_publish_v036.sh`、`python -m py_compile nas-collector/main.py`、`git diff --check` PASS。
- Build PASS，仍用受管CA secret、不停用TLS、不改交付Dockerfile；新main.py SHA256：0711b2a489c4aa8ac5ad26a79f0a4e012512b0e75a73eac76a0fc7a205afbf1c。

## 原地更新

合併更新程式，保留config.json／sectors.json／data／SQLite／r2-sync。重新建置原專案映像，同為0.3.6不能只重啟容器。沿用唯一驗收指令：

```
sh /volume1/docker/nas-collector/daily-publisher/daily_publish_v036.sh --acceptance
```

先核對tradeDate及counts.EXEMPT_OWNER_REVIEW、ownerException有效日期，再看publication_report.dailyMarketPublishable。新增的不同未解釋股票仍會擋住發布。每日排程保持停用；NAS與遠端R2未驗證，不宣稱已完成正式放行。
