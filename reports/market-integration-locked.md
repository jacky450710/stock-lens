# Locked 市場整合候選

正式基準 v32 `2533646d0405679c83b349ed109b6289c01b2be8`。獨立 `fix/locked-market-data-integration`，B提交 `0081288` 移植Source PR63的三個官方Change共用validator；C提交同步 adjusted-window、stock-chart-state、chart-view、CandleChart與data basis傳遞。

不修改Reader／HMAC契約、Supabase會員／Session／額度、Secret、DB binding或正式資料。Source負責Provider，Locked仍只使用原Reader；不加入Locked直連行情或Writer。

已用實際Source handler／本候選實際Locked Reader驗證官方留存TWSE+TPEx三股、缺少Change、TPEx302獨立降級與資金資料，4/4隔離相容PASS。7個共用驗證／圖表檔與Source位元組一致。Locked既有會員／HMAC／額度與圖表回歸71/71、Production Build PASS；TypeScript137條既有診斷，新增0。

C修正：較新raw選擇、阻止同日價格衝突的舊history覆蓋、獨立調整candidate驗證、僅顯示精確raw重疊區間、同日OHLCV cache失效、短週月指標不足時不顯示種子為有效訊號，以及MA價格軸裁切。不變更原手機拖動／縮放／crosshair／缺口算法。

來源仍BLOCKED：本輪沒有完整TPEx市場、沒有可完整核對的2330／1303真實還原資料。合成調整係數只做測試，非市場來源。390／1024 React SSR已驗證，但無可用受支援瀏覽器，因此手機Safari／互動與正式Sites驗收PENDING，未發布。

完整報告與機器證據位於Source整合候選 `fix/market-data-integration` 的 `reports/market-integration-final.md`／`.json`。未改PR62固定候選、未啟用Writer／Automation、未套migration、未修改正式設定。

正式保留Locked v32 Deployment `appgdep_6adce9771f9c8191a5f647ea0152c505`：https://stock-lens-deployment-probe.jacky-peggy-6679.chatgpt.site/ 。Source保留v61／Revision23 Deployment `appgdep_6ade8f4b6c9c81919a1f7ce6df3bee25`：https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/ 。這是既有metadata，不是本輪Runtime驗收。
