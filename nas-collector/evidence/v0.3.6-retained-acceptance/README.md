# 修正11/10後無法驗收11/09有效Generation的死結

原--publish-acceptance錯誤沿用每日時效檢查；15:30後會因9日資料不是10日而停止。這是先前實作的限制，不是R2資料已壞。版本仍v0.3.6，原腳本原指令不換：

```
sh /volume1/docker/nas-collector/daily-publisher/daily_publish_v036.sh --publish-acceptance
```

## 新行為

僅此入口透過明確retained-acceptance模式，選本地最新可重新驗證的保留批次（最多讀取64個候選，不上傳所有歷史）。可在11/10收盤後驗11/09；不偽裝成11/10，不更改舊行情或其Generation ID，不修改根目錄latest.json／quote_attempts／run_status來冒充成功。

失敗新預覽若覆蓋根目錄狀態，從舊批次核心JSON及institutional index重建檔案清單，完整驗證檔案Hash與原始來源。這是重驗，不聲稱不存在的舊run成功紀錄。優先驗原封存masterVersion及原ISIN回應；舊批次無masterVersion時，只能使用日期不晚於Generation且原始ISIN值相符的本地名冊，不能猜名冊。

原始報價回應逐筆重播，日期、來源URL、股票代號、股數、價格及所有欄位仍必須相符；壞值不能靠重新算本地Hash過關。法人原始報告／SQLite值、保留逐日數值及3/5/10/20/30/60期間重新對帳；摘要保留所選Generation的完整性，不用稍後SQLite新進度冒充原封包已完整。來源缺失、未來日期、無有效候選就停止。

報告及指標明示：acceptanceOnly=true、publicationPurpose=HISTORICAL_RUNTIME_ACCEPTANCE、targetTradeDate=2026-11-09、currentTradeDate=2026-11-10、currentDailyPublishable=false。dailyMarketPublishable沿用舊欄位，意思是「該資料日品質通過」，不是「今日行情」。11/09人工例外仍只依11/09資料日適用，不延長至11/10。

既有每日指令不帶驗收參數，仍要求最新已完成交易日及本次成功收集證據，不能藉reuse-preview偷偷放寬。遠端GET／全檔Hash／指標兩階段流程不變；若R2已有較新的交易日，即使其Generation ID較小，也拒絕歷史驗收倒退覆蓋。既有不可變manifest若曾staged，重用時的指標仍按本輪驗收目的標明歷史用途。

## 驗證

比較基準e6af3a52f3abf7c03098dcf81ff70d7ba3b5974f。

- `python -m unittest discover -s nas-collector/tests`：230/230 PASS。
- 非root／read-only／network none／384MiB容器，同一測試集230/230 PASS，非NAS或私人R2實測。
- Build、py_compile、Shell語法、Compose、git diff --check PASS。
- main.py SHA256：711df759d369bf3678a8ec4b8ccff1dd66072d3374abe271f2eafc58f9d64dd0。

新增回歸含：11/10接受9日保留批次／每日模式仍拒絕、較新失敗預覽不破壞舊批次、原始行情／名冊／法人摘要及期間遭改不通過、無原始證據不抓網路猜補、不重跑收集、保留歷史計數不被SQLite新進度誤增、未來交易日仍拒絕，以及不得回退較新R2交易日。

僅合併更新程式並重新建置原映像，保留config、data、SQLite、Cloud Sync及唯讀設定；不要重建專案。正式驗收仍需既有唯讀R2設定，並在成功讀回全檔及指標後才remoteVerified=true。本輪沒有連NAS／私人R2，沒有啟用排程或修改Sites。
