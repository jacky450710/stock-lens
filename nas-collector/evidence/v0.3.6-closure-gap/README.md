# 10/23 分鐘 K 日曆回歸與發布攔截診斷

Owner回報NAS安裝檢查PASS、主機/容器SHA一致及SQLite檢查PASS；本工作環境沒有登入NAS，未取得該次原始JSON。Owner回報PUBLISH_UNEXPLAINED_MARKET_GAPS，以及backfill、2330.TW 30/60m exitCode1。不能只由exitCode推定它們為同一原因。

## 已重現並修復

main.py yahoo_minutes逐筆使用市場日曆，缺K序列卻呼叫未指定市場的calendar.sessions。TWSE 10/23公告已正確存在，但後段缺K檢查重新把該日列入。合成10/22及10/27完整開盤分鐘K：修復前15/30/60m三情境均錯誤列10/23缺口（before.txt）；修復後使用同一市場日曆，三情境均完整。真實開盤日缺K仍拒絕complete；TPEx公告未具備時不借用TWSE範圍強行排除。

沒有新增10/23假行情／法人、沒有更改SQLite、沒有刪NAS資料、沒有改R2／同步設定。版本仍0.3.6，以Commit及main.py SHA辨識，更新後需要重新建置原映像。

## 不可混淆的發布原因

PUBLISH_UNEXPLAINED_MARKET_GAPS只出現在validate_daily_snapshot當日行情／名冊對帳的FETCH_FAILED分支；歷史backfill與minutes失敗只是historicalWarnings，不會直接造成這個錯誤。TWSE 10/23既有休市套用也不會自行解釋當日失蹤股票。沒有原始reconciliation.json，不能聲稱17檔差額或其他缺口已解決。

修正使publication_report.json保留details.market、tradeDate、counts及difference逐檔代號／原因；historicalWarnings及currentMarketFailures分開，保留原errorCode及嚴格攔截。這是診斷補強，不是放寬門檻。

## 證據及驗收

- Python：`python -m unittest discover -s nas-collector/tests`，181/181 PASS。
- 非root、read-only、network none、384MiB容器，同一測試集181/181 PASS，非NAS行情驗證。
- Docker build PASS（沿用受管環境CA secret，交付Dockerfile不含CA且不關閉TLS）；Build日誌見build.txt。
- `sh -n nas-collector/daily-publisher/daily_publish_v036.sh`、`python -m py_compile nas-collector/main.py`、`git diff --check` PASS。
- main.py SHA256：6d84e754b4a23bc0057615ca6272a1173a820dca68bd392b18d7035e6244d2c2。
- TWSE官方10/23 PDF及Hash仍在evidence/v0.3.6；本輪未取得TPEx原始公告，不冒充已確認兩市場共同公告。

## 下一項必要實機證據

目前的data/reconciliation.json可直接識別當日未解釋差額；無須先重跑或上傳資料庫／config／金鑰。更新程式後可沿用同一--acceptance指令，publication_report.json會直接帶逐檔原因。排程保持停用，遠端R2未驗證不放行。
