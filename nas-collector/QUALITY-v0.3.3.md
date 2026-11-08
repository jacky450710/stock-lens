# Stock Lens NAS Collector v0.3.3：資料品質與證據

## 範圍與實機證據界線

本版僅修改 `nas-collector/`。Dockerfile、容器權限、掛載、資源限制、SQLite schema、既有設定欄位與 Sites／R2 關閉策略不變；Compose 僅升 image tag 至0.3.3。沒有進入 Owner NAS、寫入 Sites D1、部署網站或上傳 R2。

Owner最新回報：普通股名冊1955（TWSE1058、TPEx897）、有效當日行情1938（TWSE1055、TPEx883），差額17（3、14）。這是 Owner 提供的統計；本輪沒有收到對應17檔代號、最新 universe.json、SQLite 或原始行情，所以**不能列出真實17檔個別原因，也不能斷言全數停牌**。先前v0.3.1容器診斷不能代替最新品質報告。

## B：年度日曆修復

1. `build_calendar` 對前一年／當年分開請求官方 holidaySchedule。ROC／西元參數有界比較；回應年度不符或不明確時才比較下一種參數。403／429／轉址不以其他身份重試。
2. queryYear、title、完整日期中出現的年度必須一致；回應年度須符合當次目標。跨年度重複原文 Hash、重複年度紀錄、摘要Hash不符都拒絕。只靠URL年度或相同回應複製兩份不算證據。
3. 同年度同日事件去重、保留原因；同日互相矛盾的開／休市紀錄拒絕。開始／最後／恢復交易的日期不當成休市。
4. 保存 `calendar-2025.json`、`calendar-2026.json` 及合併 `calendar.json`（依設定年度滾動）。每份含來源URL、原文Base64、SHA-256與去重數。載入時重新驗證，不信任被手動加進頂層closures的日期。
5. `extra_closures` 保持設定相容，但 `owner-confirmed` 不再直接生效。未證實事件進入 `quarantinedClosures`，不能改變60/20/10/5/3分母或分鐘K日曆。
6. 臨時事件需要實際官方公告URL、原文Hash、明確審閱的休市日期／適用市場。程式驗證官方網域、取得原文Hash與審閱欄位；**不宣稱能自動讀懂所有公告PDF**。語意、是否全市場適用仍需有據審閱。

可選設定格式（URL必須替換為已核對的真實公告；不可直接照抄佔位文字）：

```json
{
  "date": "2026-10-23",
  "reason": "依官方公告填入實際原因",
  "officialAnnouncement": {
    "url": "實際官方HTTPS公告URL",
    "sha256": "實際公告原文的64位SHA-256",
    "closedDates": ["2026-10-23"],
    "scope": "ALL_MARKETS",
    "reviewedAt": "2026-11-08T00:00:00+08:00",
    "reviewNote": "實際公告中日期與全市場休市範圍的核對依據"
  }
}
```

沒有公告時請留空；本版沒有預設把10/23宣告為開市或臨時休市，僅依可驗證年度表排程並揭露未證實事件。年度表以外的臨時變動仍是需要取得的證據。

本輪 Codex 對2025／2026官方日曆端點各一次請求回傳 HTTP307（未跟隨），不是NAS來源驗收成功。留存2026官方fixture解析通過；2025與雙年度取回行為用明確標示合成資料驗證，仍需台灣NAS實際取回。

## A：差額歸因與未完成來源接線

`reconcile` 讀取同一目標交易日SQLite行情與普通股名冊，輸出 `data/reconciliation.json`：

- `TRADING`：已通過行情解析且有有效成交價。
- `NO_TRADE`：官方同日明確零成交量資料，不捏造收盤價。
- `SUSPENDED`：已核對官方事件的市場、代號、開始／結束／恢復交易日期與原因；附來源及原始Hash。
- `NOT_YET_LISTED`：官方名冊掛牌日在目標日之後。
- `FETCH_FAILED`：沒有有效行情且無足夠合法原因證據；reason明示未解決／隔離原因，不表示已證實網路失敗。

舊日期行情不能抵充今日覆蓋；不同市場不互相套用停牌證據。原始覆蓋率與扣除已確認停牌／未掛牌後的可交易母體覆蓋率分列，不改動行情發布門檻。

`config.json` 可新增 `suspension_sources`（最多4個官方HTTPS JSON來源）。每個來源需經核對後指定 `market`、`url`、`dataPath`、`fields`（symbol/status/startDate/reason，選填endDate/resumeDate）與 `suspendedValues`。只支持明確欄位對應，不猜測API、欄位或停牌期間；每個已配置來源每輪最多1次請求，失敗保留 NOT_VERIFIED。HTTP原文與收據沿用data/raw。

**目前未取得官方停牌端點／欄位與最新17檔原文，預設 sources=[]。因此自動歸因器已離線驗證，但官方停牌清單自動接線與實際17檔對帳仍未完成。** 沒有偷偷以mock事件代替官方資料。

|市場|Owner名冊|Owner有效行情|差額|實際代號及原因|
|---|---:|---:|---:|---|
|TWSE|1058|1055|3|UNKNOWN：缺最新名冊／行情／官方事件證據|
|TPEx|897|883|14|UNKNOWN：同上|
|合計|1955|1938|17|尚未逐檔確認，不宣稱SUSPENDED|

NAS執行 `reconcile` 可先列出真實差額代號；後續核對官方停牌來源後再次執行，無須刪庫。請提供該JSON供核對，不必匯出整個SQLite或私人NAS資訊。

## C：60/60 SQLite驗收

- 目標為修復後日曆的最近60個唯一、排序正確交易日。
- 市場報表URL／市場／日期、整日內容Hash、revision、筆數與SQLite主鍵須一致。
- 每日原始 `.body` 必須存在且Hash符合；重新執行原始TWSE T86／TPEx dailyTrade解析，對比SQLite每筆保存值。
- 法人各欄須為整數股，外資拆項與三大法人合計對帳；張數以股／1000輸出，不混淆單位。
- 個股逐日列actualDates／missingDates／sourceChecks；缺一日就是59/60，部分期間保留已取得合計但complete=false。不用報表缺列填假零。
- `status` 的 `stockDayCounts`／`stocksWith60VerifiedDays` 為全市場個股摘要；`--symbols all` 輸出全名冊期間細節，檔案較大。
- 舊檔有完整報表但沒有原始證據時，降為未驗證，後續有界backfill會補取，不因COMPLETE checkpoint永遠跳過。成功原文可修復損壞資料／來源資訊；SQLite schema維持版本3。

## 隔離驗收

實際命令與結果見本版提交的驗證日誌：

- `python -m unittest discover -s nas-collector/tests -v`：80/80。
- Docker build `stock-lens-nas-collector:0.3.3`。
- 非root、read-only root、network none容器同一測試集：80/80。
- 容器CP950 universe → SQLite backfill → status smoke：PASS，實際寫入隔離 `/app/data`。
- `python -m py_compile nas-collector/main.py`、`sh -n nas-collector/run.sh`、Compose config、`git diff --check`。

新增25項合約測試。雙年度、公告、停牌、兩市場60日來源回放及17檔統計情境均為明確標示合成資料；既有保留官方資料的解析測試持續執行。不能以此宣稱NAS已有真實60/60或已找到真實17檔原因。
