# 統一投信 00981A 官方完整持股驗證

- 官方基金頁：`https://www.ezmoney.com.tw/ETF/Fund/Info?fundCode=49YTW`。頁內 `DataFund.sFundCode=49YTW`、`sStockNo=00981A`。
- 前端在基金頁讀取內嵌 `DataAsset` JSON；`AssetCode=ST` 的 `Details` 為完整股票投資組合，非 9 筆異動。股票欄位是 `DetailCode`、`DetailName`、`Share`、`NavRate`、`TranDate`。`DataAssetDetailSchema` 定義表格四欄。頁面另顯示基金淨值與股票資產。
- 官方下載：前端 `getAssetXLSNPOI` 請求 `GET https://www.ezmoney.com.tw/ETF/Fund/AssetExcelNPOI?fundCode=49YTW`。官方 XLSX 首列標示民國 `115/09/24`；股票區獨立有 50 列，代號、名稱、股數、權重與內嵌資料逐筆相同。
- Server-side 重現：`GET /ETF/Fund/Info?fundCode=49YTW` 首次 HTTP 302，`Location` 為同一 URL，並設 `__nxquid` cookie；攜 cookie 重送得 HTTP 200 HTML（含 `DataAsset`）。XLSX 路徑 HTTP 200，`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`。正式 adapter 限定同 URL 的一次 cookie redirect，不接受其他轉址。
- 驗證日期：`2026-09-24`；Excel 日期與 50 筆 `TranDate`、資產資料 `EditDate` 相符。預期筆數 50、實際 50、唯一股票代號 50。
- 權重合計 `97.02%`；官方股票資產 NTD 281,741,779,235、淨資產 NTD 290,341,568,586，股票資產占比約 `97.04%`。50 筆 `Amount` 合計亦等於股票資產。微量股票的官方權重是 `0.00%`，其股數仍保留，沒有自行補 0。
- 以官方 XLSX 股票列數作獨立 `expectedCount`；若 HTML 清單缺列、重複代號、欄位不符、日期/資產不符或權重不合理，解析器拒絕 `complete:true`。本輪僅建立 current snapshot；未推算前一期或權重變動。
