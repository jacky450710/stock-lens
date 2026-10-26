# 市場整合 — A／B 里程碑

基準 PR #63 `eda90387a47cfe022148251cbb8825bd33482f1d`；PR #62 `9ac89a1` 不改。

## A：SOURCE_BLOCKED

當前 managed environment 的 enforced 網域清單不含 `www.tpex.org.tw`。沿用上一輪 2026-10-26 10:38:57 UTC 有界請求證據（`reports/tpex-round1-recovery-evidence.json`）：CONNECT 403，未取得官方 HTTP／日期／schema。原正式 Sites v56 保存日誌為 302 → 同源 `/errors`，不是 Codex 403。本輪不重試同主機 URL，不跟隨錯誤頁，不啟用正式診斷。

保留主 OpenAPI `https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes`、每日收盤備援 `https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes` 及原 CSV／歷史路徑。沒有可存取的新官方 OpenAPI specification，不能宣稱已核對當前規格。完整當日母體、有效股數、全市場 Change 覆蓋率均 UNKNOWN；只有 10/22 三檔留存樣本。官方來源全市場 PASS 未達成。

## B：候選相容性 PASS（隔離）

固定 Locked v32 `2533646d0405679c83b349ed109b6289c01b2be8` 的 `data-integrity.ts`／`live-market.ts` 與 Source PR #63 之前一致，缺少 official Change 證據驗證；因此較新的 Source quote／summary 雖有正確當日參考價，舊 Locked validator 仍可能拒絕缺少 previousTradeDate 的參考價。

獨立 Locked 分支 `fix/locked-market-data-integration` 只移植 `official-change-reference.ts`、`data-integrity.ts`、`live-market.ts`；不是複製 Source hosting、Provider 或 D1。HMAC protocol、membership、Session、額度、Secret、API 授權檔不改，會員仍走原 Supabase。後續 C 共用圖表修復另行驗收，不以 A 來源受阻拖延相容修復。

`tests/market-source-locked-integration.test.mjs` 直接 build 兩個候選的實際 Source handler／Locked Reader，而非只用 frozen 客戶端 fixture；測試參數 `STOCK_LENS_LOCKED_CHECKOUT` 指定隔離候選 checkout，不是憑證。

4/4 PASS：

1. 留存三檔 TPEx 原始欄位 + 留存 TWSE 10/22 回應，混合熱力圖／quote／summary 的價格、Change、日期一致；當日參考價不冒充前日收盤。
2. 合成 6274 Change 缺失，其 reference、changePercent 維持 null／灰色，不變成 0%。
3. 合成官方 TPEx 302，TWSE 日期／熱力圖獨立正常；不製造上櫃行情。
4. 共用 validator 檔案對等、Source `DB`／Locked `d1:null` 身分分離。

全程 Writer=0、無 proof；Source D1 total_changes 不變，Locked 若讀本機 DB 或呼叫會員／扣次函式就使測試失敗。匿名 Source Reader 仍拒絕。這是隔離回放，不是正式 Sites 連線或會員操作成功的宣告。Source／Locked 都不部署。

最小發布順序（僅計畫）：確認後續 C 測試／Build → 維持原 owner-private／Reader credentials → 先確認 Locked validator 與 Source payload 相容，再依原發布流程同步候選。不得因 B PASS 自行跳過正式 migration／備份 Gate；Writer／Automation 仍關閉。回退各自已保存版本，不能複製 Source DB binding 至 Locked。
