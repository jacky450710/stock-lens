# 00878 與 00981A 前一期官方完整持股

## 00878 國泰投信

- 既有 `FundCode=CN`；直接以 `SearchDate=2026-09-23` 查官方 `GetETFAssets`、`GetETFDetailStockList`、`DownloadETFWeightExcel`。三者均 HTTP 200；資產回應 `preDate=2026/09/23`，Excel 日期相同。
- 前一期 29 筆、Excel 股票區 29 筆、唯一代號 29；股票權重合計 97.37%。官方資產占比與權重合計相符；所有股票欄位與 Excel 逐筆相同。
- 2026-09-24 current 29 筆；兩期權重差異：new 0、added 11、reduced 12、unchanged 6、removed 0。

## 00981A 統一投信

- 官網 `/ETF/Transaction/PCF` 的前端程式使用 `POST /ETF/Transaction/GetPCF`，body `{ "fundCode": "49YTW", "date": "115/09/24", "specificDate": true }`；歷史下載為 `GET /ETF/Transaction/PCFExcelNPOI?fundCode=49YTW&date=115%2F09%2F24&specificDate=true`。兩個回應均 HTTP 200；JSON 的 `asset` 包含 `AssetCode=ST` 完整股票，XLSX 股票區同為 50 列。
- **公告日 115/09/24 與持股交易日不同**：PCF `PostDate` 對應 2026-09-24；每筆股票 `TranDate` 對應 2026-09-23（台灣時間）。以前一期交易日 2026-09-23 建立 snapshot，沒有把公告日誤當揭露持股日。
- 前一期 50 筆、XLSX 股票區 50 筆、唯一代號 50；股票權重合計 97.85%，股票 `Amount` 合計等於官方資產 NTD 286,761,952,375，與官方 NAV NTD 293,016,563,347 比率相符。代號、名稱、股數、權重逐筆符合官方 XLSX。
- 2026-09-24 current 50 筆；兩期權重差異：new 0、added 9、reduced 14、unchanged 27、removed 0。
- Server-side POST 首次可收到同站 307 cookie redirect；只在相同 URL 與官方 cookie 符合時重送一次。歷史 adapter 已實際以 Node 取得並驗證 50/50；不使用 9 筆異動資料。

`compareFullHoldings` 僅在兩個完整 snapshot 日期先後正確時分類 new/added/reduced/unchanged/removed；沒有缺失資料補 0。本輪 ETF targeted tests 10/10 PASS；未 Build 或發布 Sites。
