# Stock Lens Premium — 第一階段獨立手機預覽

基底：`c079e2c62deceb361f2010e137196e5469f68434`（最新穩定 Unlocked 共用 UI）。
分支：`feature/stock-lens-premium-preview`。

## 本地展示

安裝現有依賴後執行：

```sh
npm run preview:premium
```

瀏覽 `http://127.0.0.1:8910/preview/`。

這是可操作的 React/Vite 預覽，沿用既有 Stock Lens 元件與
`resolveStockData`、`decisionOverview`、`stock-visual-data`、價格 formatter。
不新增正式 API、Worker、D1 binding、資料來源或 membership wrapper。
正式 app entry、計算公式、publication gate、會員權限均未修改。

## 視覺範圍

- 深海軍藍與薄荷綠的 preview-only design tokens。
- 中文名稱與價格層級、sticky 個股 Tabs、底部手機導覽。
- 七個串接節點；預設只有中文短狀態，點擊展開／收合評估依據。
- 每日法人正負柱狀圖及 tap tooltip。
- 月營收柱狀圖與 YoY 折線、同業 Q1–Q3 區間與當前 PE marker。
- F1 CDP 真實五價位位置、賽道 marker、收合的觀察劇本。

這是第一階段視覺展示；其他市場頁面、完整 K 線介面、排行榜、自選與
Locked 會員畫面的 Premium 視覺尚未改造。既有實作仍保留在原 app 中，
預覽底部導覽只供個股視覺演示，並不替代全站 routing。

## 預覽資料

`fixture.json` 來自既有本地合法測試 fixture，再產生可展示正負值的合成序列。
所有資料只供 preview，介面明確顯示「本地合成預覽資料 · 非當日正式行情」。
名稱用於版面展示；數字、同業樣本與 ETF 訊號不代表任何正式交易日。
不要將此 fixture 匯入任何 production binding。

只有需要重建本地演示資料時才執行：

```sh
node preview/generate-fixture.mjs
```

## 截圖與驗收

啟動預覽伺服器後，使用本地 Chromium 擷取實際 App：

```sh
node preview/capture-preview.mjs
```

六張 PNG 與 `verification.json` 保存在 `preview/screenshots/`。
390／430 均以 844px 高度檢查五個 Tabs、溢出、sticky、中文節點、底部留白，
並驗證展開、收合、tooltip、圖表真實 mapping。
`premium-fundamentals.png` 使用 390×1050 的較高 viewport，讓營收與 PE
同時完整呈現；另有 390×844 的基本面 responsive 驗收。

本地檢查：21 項，行情／會員 API 呼叫 0，browser exceptions 0。
沒有 production build、Site 建立、Deploy、正式 D1 操作或正式分支更新。
第二階段須待使用者確認本次畫面後才開始。
