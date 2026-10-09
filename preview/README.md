## Premium dual theme

The production root selects Unlocked / Locked from `STOCK_LENS_MODE`. Both use the same PremiumThemeProvider, tokens and core UI. The existing Premium Preview ID is retained as Premium Unlocked. Premium Locked owns a new DB with the original Locked membership migration; no original member records or credentials are copied. Theme preference is a visual-only localStorage key; bootstrap runs before body paint.

Run `node preview/premium-theme.test.mjs` and `node preview/capture-premium-themes.mjs` for focused theme QA. The latter intercepts APIs with clearly marked synthetic local data and does not write production. New screenshots are kept outside Git.

# Stock Lens Premium — Midnight Mint (independent Site)

Branch: `feature/stock-lens-premium-preview`.
Site: `appgprj_6ac7d3e5dd448191a733e606cae4b7b2`.

## Deployed app

The normal `app/page.tsx` entry renders the complete `StockHome`, not the local fixture shell.
All market views, searches, bottom navigation, raw/adjusted price modes, five tabs,
institutional/ETF evidence, indicators, decision modules, revenue, valuation and news remain available.
Premium components receive the existing `resolveStockData` result. No scoring, CDP,
peer statistics, institutional formulas, publication gate or provider has changed.
The red race illustration is original artwork, with two far and two near wheels and no team marks.

## Data isolation

Premium uses its own platform-provisioned `DB` and `STOCK_LENS_MODE=unlocked`.
No original Site identifiers are deployment targets. No original D1 schema, settings,
member data, sessions or credentials are copied or changed.
The previous trusted export route writes an audit into its source DB, so it is deliberately
not called. Public provider refresh and existing validation run against Premium's DB only.
Missing or unavailable sources remain explicit states. A successful build is not proof that
all provider snapshots have already backfilled. No fixture is imported by the deployed app.

## Focused verification

- `node preview/midnight-visual.test.mjs`: 10 rendering/mapping/absence checks.
- `node preview/premium-deployment.test.mjs`: 5 destination/integration/data/artwork checks.
- `node preview/capture-premium-site.mjs`: actual Chromium, 390/430, exact production component.
  API fixture interception is local visual QA only; it is not a hosted data source.
  Screenshots and report are outside the branch, under `/workspace/work/premium-deploy/screenshots`.
- `npm run build`: Cloudflare-compatible Premium Worker and client bundle.

## 本地展示

沿用專案現有依賴：

```sh
npm run preview:premium
```

開啟 `http://127.0.0.1:8910/preview/`。這是可操作的 React/Vite App，
使用純前端 preview entry，沒有 Cloudflare plugin、D1 binding 或 API 呼叫。
這個本地 fixture shell 供 UI 比較；正式 Premium entry 使用完整 StockHome 與真實 API。

## 吸睛版視覺與功能

- `midnight-tokens.css` 集中定義 Navy／Mint／Blue／Amber／Coral、字級與觸控尺寸。
- 高對比 Hero：中文名稱、40px 等寬數字、產業、預覽資料日期與可切換自選按鈕。
- 七大面向：兩列正常由左至右排列的發光圓形節點、既有引擎狀態。
  點選法人顯示最近法人合計與既有 5 日淨買比，最多三條簡短依據；完整依據預設收合。
- 法人分組柱狀圖：5／10／20／30 日，紅買綠賣、清楚零軸與 touch tooltip。
- 營收雙軸：Mint 柱狀圖、Blue YoY 折線，6M／12M／24M，沿用已解析序列。
- PE 區間：既有 Q1／Q3 與 current marker，明確稱為同業中間 50% 分布。
  樣本不足或負 EPS 不畫區間；顯示樣本數與日期。
- F1 CDP：總覽的主視覺；精緻紅色側面賽車、分層速度線、真實五價位及股價比例。
- 技術：沿用 production chart view，保留日／週／月 K、一般／還原、MA、KD、MACD、量能、支撐壓力與型態。
- 法人預設 10 日，三色分組柱狀圖與累計摘要；保留法人期間累計及 ETF 證據。
- 決策、七步明細、營收估值、產業新聞沿用既有共享元件。
- 五個 sticky Tabs、44px 觸控區、底部安全留白與 reduced-motion 支援。

這是個股 Premium 視覺預覽；其他市場頁面與 Locked 會員畫面未改造。
正式 app 仍完整保留，本輪不替換正式 entry 或正式網址。

## 資料與隔離

`fixture.json` 沿用 V1 的本地合法合成 fixture，未重新生成。
畫面與各圖表均明確標示合成預覽；數字、同業樣本與 ETF 訊號不代表當日正式行情。
資料映射沿用 `resolveStockData`、`decisionOverview`、`stock-visual-data` 與 shared price formatter。
不修改七步規則、法人公式、CDP 或 PE 統計；缺資料不補零。
不要將 fixture 匯入正式 D1。

## Focused tests 與實際瀏覽器截圖

```sh
node preview/midnight-visual.test.mjs
node preview/capture-showcase.mjs
```

10 項 focused presentation tests；37 項 Chromium/CDP 檢查。
390／430 × 844 檢查全部五個 Tabs、頁面溢出、中文節點、sticky、底部留白、
展開／收合、tooltip、資料與 marker 映射。另以非等距 CDP fixture 驗證賽道比例，
以缺資料、負 EPS 與不足同業樣本驗證不畫假圖。

本輪實際 Chromium PNG 輸出到分支以外的 `/workspace/work/stock-lens-premium-showcase/`。
不將新截圖存入 GitHub 分支 `preview/screenshots/`；舊版比較截圖保持原樣。
可用 `PREMIUM_SCREENSHOT_DIR` 指定其他本地輸出資料夾。

390／430 的標準 844px viewport 都有驗收。
另使用較長 viewport 擷取總覽展示（1560px）、營收與 PE（1200px）。
截圖包含兩種手機寬度總覽、七大面向展開、法人、營收／PE、PE 獨立卡、F1 及技術頁。
`premium-showcase-verification.json` 記錄測試項目；API 呼叫 0、browser errors 0。

沒有 production build、Site 建立、Deploy、正式 D1 操作或正式分支更新。
完成後停止，待使用者確認畫面後才開始下一階段。
