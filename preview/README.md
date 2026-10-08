# Stock Lens Premium — Midnight Mint V2

獨立分支：`feature/stock-lens-premium-preview`。
V1 比較基底：`7e0484006fd4fb30e742d2a5a2c8686767d9e857`。
正式 UI 基底：`c079e2c62deceb361f2010e137196e5469f68434`。

## 本地展示

沿用專案現有依賴：

```sh
npm run preview:premium
```

開啟 `http://127.0.0.1:8910/preview/`。這是可操作的 React/Vite App，
使用純前端 preview entry，沒有 Cloudflare plugin、D1 binding 或 API 呼叫。
本輪僅修改 `preview/`，正式 entry、資料來源、評分、CDP、同業統計與會員權限未修改。

## Midnight Mint 視覺元件

- `midnight-tokens.css` 集中定義 Navy／Mint／Blue／Amber／Coral、字級與觸控尺寸。
- 高對比 Hero：中文名稱、38px 等寬數字、產業、預覽資料日期與可切換自選按鈕。
- 七大面向：兩列正常由左至右排列的發光圓形節點、既有引擎狀態。
  點選法人顯示最近法人合計與既有 5 日淨買比，最多三條簡短依據；完整依據預設收合。
- 法人分組柱狀圖：5／10／20／30 日，紅買綠賣、清楚零軸與 touch tooltip。
- 營收雙軸：Mint 柱狀圖、Blue YoY 折線，6M／12M／24M，沿用已解析序列。
- PE 區間：既有 Q1／Q3 與 current marker，明確稱為同業中間 50% 分布。
  樣本不足或負 EPS 不畫區間；顯示樣本數與日期。
- F1 CDP：真實五價位與股價比例定位，突出觀察關卡、低干擾車形 marker。
- 五個 sticky Tabs、44px 觸控區、底部安全留白與 reduced-motion 支援。

這是個股 Premium 視覺預覽；完整 K 線介面、其他市場頁面與 Locked 會員畫面
尚未進行 Premium 視覺改造。既有實作保留在正式 app，預覽底部導覽只供本地展示。

## 資料與隔離

`fixture.json` 沿用 V1 的本地合法合成 fixture，未重新生成。
畫面與各圖表均明確標示合成預覽；數字、同業樣本與 ETF 訊號不代表當日正式行情。
資料映射沿用 `resolveStockData`、`decisionOverview`、`stock-visual-data` 與 shared price formatter。
不修改七步規則、法人公式、CDP 或 PE 統計；缺資料不補零。
不要將 fixture 匯入正式 D1。

## Focused tests 與實際瀏覽器截圖

```sh
node preview/midnight-visual.test.mjs
node preview/capture-midnight.mjs
```

6 項 focused presentation tests；30 項 Chromium/CDP 檢查。
390／430 × 844 檢查全部五個 Tabs、頁面溢出、中文節點、sticky、底部留白、
展開／收合、tooltip、資料與 marker 映射。另以非等距 CDP fixture 驗證賽道比例，
以缺資料、負 EPS 與不足同業樣本驗證不畫假圖。

實際瀏覽器 PNG 保存在 `preview/screenshots/`：

1. `midnight-mint-v2-overview-390.png`
2. `midnight-mint-v2-overview-430.png`
3. `midnight-mint-v2-seven-steps.png`
4. `midnight-mint-v2-capital-flow.png`
5. `midnight-mint-v2-fundamentals.png`
6. `midnight-mint-v2-f1-cdp.png`
7. `midnight-mint-v2-comparison.png`

基本面截圖為 390×1100，完整呈現兩張圖；基本面另外通過 390／430×844 驗收。
並排圖為 Chromium 渲染 `v1-v2-comparison.html`，使用未更動的 V1 PNG 與新 V2 PNG，
不使用 AI 概念圖。V1 六張截圖與原始 capture script 保留；該 script 對應 V1 commit。

`midnight-mint-v2-verification.json` 記錄檢查項目：API 呼叫 0、browser errors 0。
沒有 production build、Site 建立、Deploy、正式 D1 操作或正式分支更新。
完成後停止，待使用者確認畫面後才開始下一階段。
