# TPEx 上櫃行情修復第一輪

基準為 PR #62 固定候選 `9ac89a171763eeab30795f4b8a39bcded6851817`；獨立分支 `fix/tpex-round1-official-quotes`。本輪不合併或修改 PR #62、不部署、不寫正式 D1、不啟用 Writer／Automation／診斷、不改 Secret、會員、額度或 HMAC 契約。

| 項目 | 狀態 | 實際證據 |
| --- | --- | --- |
| 最新官方資料取得 | BLOCKED | 本輪 Codex 一次請求遭 CONNECT 403，未到達 TPEx |
| 漲跌幅完整性 | PARTIAL | 同一 10/22 留存三筆樣本，0/3 → 3/3；不是全市場覆蓋率 |
| 隔離驗收 | PASS | 專項、持久化核心、安全及 Reader 回歸和 Production Build 通過 |
| 正式 Sites Runtime | NOT_TESTED | 本輪未發布或啟用診斷，無新 Runtime HTTP 證據 |
| 正式部署 | NOT EXECUTED | 保留 Unlocked v61／Revision 23、Locked v32 |

## 來源與失敗層

保留原官方路徑，沒有新增 Provider、網域、Key、服務或資料庫：

- 主來源：`https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes`。
- 既有備援：`https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes`。
- 既有前日驗證：`https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=YYYY%2FMM%2FDD&response=json`。

保存的 Sites v56 安全日誌（`reports/otc-source-recovery-evidence.json`，2026-10-24 16:16:03 UTC）記錄前兩條路徑均 HTTP 302，同主機 Location `/errors`，未跟隨，錯誤 `OFFICIAL_REDIRECT_ERROR_PAGE`。這是解析前的失敗；沒有官方政策回覆或成功對照，尚不能證實是端點契約、IP／Runtime 環境或官方網關限制。公開 OpenAPI 不使用 API Key；未偽裝或更換認證。

本輪 2026-10-26 10:38:57 UTC 僅對既有備援請求一次：manual redirect、6 秒／2 MB 上限，29 ms，curl exit 56、代理 CONNECT 403。上游 status、Location、Content-Type、資料日期與有效筆數均未知；停止重試，不繞過代理。這不是官方 HTTP 403，也不是 Sites 新實測。

**本輪沒有已驗證可從 Sites 成功取得最新完整市場資料的替代來源。** 既有官方備援保留，但不能標為 AVAILABLE。歷史三筆留存格式不能證明現在整批下載成功。

## 實際修正

1. `lib/official-change-reference.ts`：沿用先前未發布候選的官方 Change 修正，以六位十進位整數精確驗證 `close - Change`。核對市場、股票、當日、raw Close／Change；id／symbol、price／close 衝突則拒絕。
2. `lib/otc-market-adapter.ts`：不再清空有效官方 Change；保留 referenceSource／referenceMethod／referenceTradeDate／verificationStatus。當日官方參考價與前一日收盤不同，`previousTradeDate=null`，不編造前日日期。Coverage 再驗證證據，不只相信 verified flag。無法解讀的 Change 不進入前日 fallback 計算。
3. `lib/data-integrity.ts`、`lib/live-market.ts`：僅對 TPEx 官方 Change 證據增加受限驗證路徑，讓 Canonical／Reader 重驗不丟漲跌幅；不是移除前收保護。TWSE 與無證據路徑維持原規則。
4. `lib/official-online-market.ts`：只有缺少可信 Change 的行才走既有前日查詢；其失敗不清空已驗證欄位。報價保留證據。TPEx cache 使用 `reference-v3`，edge 舊日期不能蓋掉較新 isolate 行情，欄位重新驗證；原日期倒退拒絕及 60 秒失敗退避保留，force 不繞過。
5. `lib/bounded-market-array.ts`：既有 8 MB／3,000 普通股／50,000 原始列與逐列上限保留，增加宣告大小預檢及讀流截止時間（預設最多 4.5 秒），防止 headers 成功後 body 永久卡住。不接受 HTML、截斷、尾碼或超限資料。

原 TWSE／T86 Writer、checkpoint、publication、source-update 控制、official-daily／calendar、Worker／hosting 均逐檔與 `9ac89a1` 核對未改；schema／migration、會員及 HMAC 檔未改。共用 integrity 僅增加 OTC 分支，完整核心回歸確認 TWSE／T86 行為未改。保留既有授權 gate，沒有啟用 Fugle 或其他第三方來源。

## 留存實際資料驗證

`tests/fixtures/official/tpex/2026-10-22-selected-quotes.json` 是先前從主 OpenAPI 保留的三檔選定原欄位，不是完整 HTTP 回應；不能外推最新交易日、全市場母體或公司行動覆蓋率。

| 股票 | 收盤 | 官方 Change | 當日參考價 | 漲跌幅 |
| --- | --- | --- | --- | --- |
| 6173 | 293.5 | +9 | 284.5 | +3.163445% |
| 6274 | 1420 | -80 | 1500 | -5.333333% |
| 3105 | 486 | -26 | 512 | -5.078125% |

相同母體：有效報價 3 → 3，已驗證漲跌幅 0 → 3，未驗證 3 → 0。成交股數／成交金額維持原值，不以價格乘量估算；資料仍是 2026-10-22、partial。來源與參考方式透過 quote、Canonical、熱力圖與 JSON Reader 傳遞。

平盤、無成交／停牌、特殊符號、混日／重複、異常 OHLCV、缺少前收、大小／期限、302、429、舊快取及 catalog 通用性使用**合成故障**測試，與上述留存資料分開；不宣稱已取得這些真實市場樣本。

Source → 固定 v32 HMAC 客戶端程式的三檔 quote／summary 隔離測試一致，D1 total_changes 無增加。此測試載入候選共用驗證模組，**不表示正式 Locked v32 已含新驗證程式**；未來發布前需同步移植共用 validator 並正式驗收。

## 工程驗收

主回歸 192/192，追加一個三檔 HMAC 案例 PASS（重跑的八例不重複計數），Production artifact 4/4，共 197 個不同 Source／產物案例；exact Locked v32 原會員／HMAC／額度測試 11/11；合計 208 個不同案例。

Production Build PASS；TypeScript 基準與候選均 127 條既有診斷，同一 missing D1Database global 的 TS2304／TS2552 提示正規化後新增 0，不能稱整個 typecheck 全綠。`git diff --check` PASS。機器證據：`reports/tpex-round1-recovery-evidence.json`。不將隔離 SQLite 或合成 HTTP 當成正式站成果。

## 正式狀態與剩餘阻擋

| 網站 | 保留版本 | 既有 Deployment ID | URL |
| --- | --- | --- | --- |
| Unlocked | v61／Revision 23 | `appgdep_6ade8f4b6c9c81919a1f7ce6df3bee25` | https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/ |
| Locked | v32 | `appgdep_6adce9771f9c8191a5f647ea0152c505` | https://stock-lens-deployment-probe.jacky-peggy-6679.chatgpt.site/ |

此表沿用既有 metadata，不是新部署或新 Runtime 核對。正式 D1、Writer、Automation、Secret 均未變。

**資料取得的核心阻擋**：目前沒有原 Sites 合法取得最新完整 TPEx 回應的可核對證據；Codex 對 TPEx 又受代理 CONNECT 限制。下一個最小驗證是取得原 Sites 去敏感的實際回應，或由 TPEx 確認目前允許的 server-side 存取契約。這需要後續受批准的 Runtime 驗證；本輪不要求使用者重跑舊診斷，不接新來源，不發布。取得資料後才核對當日官方母體及全市場 Change 覆蓋率。
