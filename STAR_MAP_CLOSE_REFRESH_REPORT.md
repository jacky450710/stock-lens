# Stock Lens 資金星圖動畫與收盤更新

基準：`b608a87cb2f96c8bb82ac41b03adb694bfdd4f4b`。本輪沒有 Deploy / Publish，沒有操作任何 Site，也沒有重新分析或改寫已修好的官方來源與 parser。

## 星圖

- 保留板塊 bubble 與既有功能；相同板塊使用穩定 React key，在資料改變時用 CSS 對 left/top/width/height 作 850ms 平滑轉場。
- 去除 52 輪碰撞排斥造成的座標偏移；不加入隨機漂浮。僅選取中的 bubble 邊框有輕微 opacity 呼吸，最多一個，不使用持續 JavaScript animation loop。
- 移除桌面固定至少 1 的軸尺度。以非零資料的實際 90th percentile 和單調 asinh 尺度呈現有效差異；保留零點與正負方向。歷史不足時 Y=50 並明示尚未計算加速度，不製造差異。
- 點選板塊後固定詳情，手機為可捲動底部面板。保留股名、代號、漲跌幅、當日法人估算金額／買賣超、成交值、資金方向與分類；個股行情日明確標示，板塊歷史區間與個股當日行情不混稱。
- 點其他 bubble 切換、點空白或關閉按鈕／Escape 關閉。所有核心資訊不依賴 hover；`prefers-reduced-motion` 停用轉場、呼吸與播放。

## 收盤更新

- Worker `scheduled` handler 已完成，排程範本在 `sites-source/config/post-close-schedule.json`，操作说明在同目錄 `POST_CLOSE_SCHEDULE.md`。**此範本尚未啟用，不代表 Sites 已建立 cron。**
- Asia/Taipei 台灣平日最早 13:35 檢查。13:30 前不納入今日收盤資料。週末跳過；休市或今日官方資料尚未發布時，不產生今日 snapshot，也不覆蓋舊有效資料日。
- 今日行情＋法人資料以官方實際日期及完整性獨立驗證 TWSE / TPEx。今日已確認市場直接重用同日 session，僅查延遲市場；不要求兩市場同步到齊才提供已確認市場。
- 13:35 起每 10 分鐘重試，16:00 後每 30 分鐘。今日完整市場不再抓今日行情或法人來源；冷啟動歷史補建每 tick 最多四個缺少日期，達標後不再抓任何官方來源。有效資料及歷史的補建分開，summary／heatmap 優先寫入 D1，前端可立即讀取。
- 手動和 scheduled refresh 共用原子 D1 lease，跨 isolate 防止並行抓取。租約五分鐘、每分鐘續租；過期可恢復，只有原 owner 能釋放。鎖忙時返回現有 snapshot＋refreshInProgress，空 DB 返回 BUILDING，避免清空畫面或重複上游請求。
- 手動刷新某市場暫時失敗，也不能刪掉該市場已驗證的同日 session；只保留同一交易日並明示 retainedMarkets／warning，絕不以不同交易日湊資料。
- 同日新官方資料／新市場到齊時，比對 officialRevision 與 marketCoverage，避免 merge 或選用同日舊星圖歷史；補建會重建對齊的新 frame。
- 前端顯示資料日、更新時間、最後檢查、等待官方今日資料／部分市場尚未完成／今日資料已完成。可见頁面每 60 秒讀取小型 D1 狀態；快照世代改變或五分鐘補查時才讀取完整快照。一般頁面讀取、history、star-map、heatmap 讀取均不觸發 upstream，強制更新仍可用。

## 驗證

- 本輪 regression **23/23 通過**：收盤前、週末、首次冷讀、今日官方尚未發布、TWSE-only、TPEx-only、雙市場完成、日期不一致、重複刷新／重試間隔、跨 isolate lock、租約續期／過期恢復／owner-safe release、同日資料保留、新市場到齊後歷史重建、Y 分布、座標與尺寸转场設定、reduced-motion、快照世代一致性。
- 真正 Chromium，390×844 touch：8 項通過，驗證同 DOM 更新中間座標與尺寸、真實 touch 固定／切換／空白關閉詳情、核心資料、固定手機面板與 reduced-motion。觀測座標位移 42.78px、尺寸变化 14.77px，轉場中間值介於前後值。
- **production build 通過**。對建出的 production Worker，觸發真正 scheduled event，使用本地真實 SQLite/D1：收盤前零 upstream、空 D1 自動初始化、兩市場同日完整、210 檔 heatmap、歷史分批、80 frames、完成後停止重抓、8 位並行快照讀者零 upstream、手動鎖忙讀舊有效快照皆通過。
- fixture profiling：首個 scheduled tick 229.2ms；8 個並行 cached 讀取 67.5ms。這是可重現的本地 fixture，不是正式網路速度或正式官方資料日驗證。
- 依本輪要求沒有重跑無關的完整測試／大型分析；既有持久化測試 fixture 僅補上新的鎖依賴，不改原驗收 assertions。
- 詳細結果：`sites-source/reports/star-map-close-refresh-verification.json`。下載 ZIP 的 `VERSION_MANIFEST.json` 記錄本次 commit SHA、基準與驗證資訊，`SECRETS_SCAN.json` 記錄匯出檢查。

## 仍須平台設定／正式驗證

部署本 commit 後，須先確認 Sites/Work 是否提供此 Site **同一 Worker 的 scheduled event**，再設定範本中的 UTC cron。若無此能力，平台必須提供排程入口；本專案沒有假裝已排程，也沒有未驗證的公開排程 URL。設定前正常每日自動更新不會自行啟用，手動強制刷新仍可用。

正式 Unlocked V1 的 URL 沒有可從目前 repository 驗證的新站紀錄；不以舊 hosting metadata 或建議 slug 冒充。需正式平台確認 cron 實際觸發、官方发布延遲、TWSE / TPEx 可達性與實機顯示。本次未 Deploy / Publish、未建立或修改 Site、未改會員／正式設定。
