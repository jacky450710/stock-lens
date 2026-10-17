# Mac 最短操作

若下載ZIP，先雙擊ZIP解壓；裡面只有下列HTML及這份說明。

1. 下載 `fugle-2330-offline.html`，在 Finder 對它按右鍵 →「打開檔案的應用程式」→ Safari。
2. 按「選擇檔案」，選取本機的 Fugle **原始 JSON 回應**（不是請求 Header、金鑰檔或試算表）。
3. 查看根數、尾棒截止時間、換算檢查、MA60與錯誤；需要回報時，只複製下方的「安全驗收摘要」。

不需專案、Python、Node、終端機、伺服器或任何安裝。單一HTML已內嵌程式與樣式，
可關閉網路後使用。不輸入API Key，不連線、不上傳、不使用瀏覽器持久儲存。
按「清除」或關閉分頁即可移除畫面中的資料；請勿儲存含輸入結果的網頁副本。

Safari須啟用JavaScript；建議Safari 15.4以上。實際Safari操作仍需Mac使用者確認；
開發環境的受管Chromium封鎖`file://`（ERR_BLOCKED_BY_ADMINISTRATOR），沒有繞過。
瀏覽器測試以同份HTML的記憶體文件檢查選檔與操作，不等同Safari本機開檔驗收。
檔案大小上限1 MiB，最多1,000筆。
Mac系統時間需正確，因既有引擎會拒絕尚未完成／未來K棒。

## 真正重用的引擎

核心基準：`1274a372a13c972190f099c7d9357912585e9fd0`。
直接打包 `lib/fugle-60m.ts` 的 `normalizeFugle60m` 及
`lib/cdp-resonance.ts` 的 `hourlyIndicators`，沒有另寫等價正常化器或MA公式。
建置器核對所有引用的`lib/`原始碼與基準commit完全相同，並把SHA-256放入HTML。
`tools/`不是正式Site的public目錄；沒有新增API或修改正式資料管線。

原引擎遇錯即停。工具對整份資料及每一列呼叫同一引擎，列出發現的所有錯誤；
不宣稱窮舉每一列的所有欄位問題。單列通過不代表整份資料通過，缺少K棒不補零、
不複製資料湊滿60根。只有整份資料被引擎接受時才使用既有MA計算結果。

「成交量換算一致」只驗證既有`volume × 1,000`程式行為，不證明官方原始單位為張。
normalizer接受也不證明交易日曆無缺漏、正式Secret有效、正式快取已發布、F1共振可用
或Premium網站已恢復。本輪沒有提供真實JSON，因此沒有完成真實資料驗收。

## 開發者重建／驗證（Mac使用者不必執行）

```text
node scripts/diagnostics/build-fugle-offline.mjs
node tests/fugle-offline.test.mjs
node tests/fugle-offline-browser.mjs
```

建置使用專案已有的esbuild，無新依賴。產物不需要任何套件。
嚴格CSP禁止連線、外部資源及表單提交；雜湊只允許內嵌的程式和樣式。
共享設定中的官方端點文字可能被打包，但請求函式、金鑰讀取及儲存路徑均未打包。
瀏覽器測試輸入明確標示的合成fixtures，不能當成使用者85根真實資料的驗收。

本輪重跑結果：8項核心／產物測試通過，目標TypeScript檢查通過；
Chromium記憶體文件的選檔、有效／無效資料、清除、390／430日夜模式通過，
外部網路請求0、腳本例外0。未部署，未呼叫任何行情API，未取得或驗證真實JSON。
