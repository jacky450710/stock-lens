# TWSE 原生持久化工程第一輪

範圍：官方取得 → 驗證 → 原 Sites D1 分批儲存 → 完整版本發布 → Source / Locked Reader。未部署、未啟用正式 Writer / Cron、未寫入正式 D1。本輪不宣稱完成整體工程的 50%；正式 Runtime 驗收仍未執行。

## 基準及正式安全條件

- Source 基於實際 v61 應用 Commit `b48b9386bd27cf593d4e4fee3a0a495f71083cdd`；Revision 23 維持不變。PR 基底為 `fix/http-diagnostics-observability`，不是未合併 OTC / 還原 K 候選。
- Locked v32 合約基準 `2533646d0405679c83b349ed109b6289c01b2be8`；本輪沒有修改 Locked 會員或 HMAC 客戶端。以該 Commit 的原始 Reader 客戶端作相容性測試。
- 本輪 Sites 唯讀 overview 核對 Source project `appgprj_6ac7d3e5dd448191a733e606cae4b7b2`、邏輯 binding `DB`，包括 `data_snapshots`、`data_snapshot_chunks`、`market_snapshot_jobs`、`institutional_daily_history` 等既有表。完整表清單及先前唯讀資料版本證據見稽核 Commit `90fdb39c4cd68a7d2df0bdd7b1989a85205f6577` 的 `reports/data-layer-audit-runtime-metadata.json`。
- 平台可讀取表清單與分頁資料；目前工具沒有原正式 D1 的受支援完整匯出、加密備份及隔離還原操作，也沒有可驗證的底層 Cloudflare database mapping / 全部正式 DDL 與索引中繼資料。**備份 / 還原 BLOCKED**，不能用既有獨立測試 D1 的 bookmark 或本輪 SQLite 代替。
- 本地 schema 來自既有 `drizzle-v2/*.sql`；本輪沒有新增或修改 migration。正式完整 schema 與索引對帳仍須納入真正的匯出 / 還原證據。
- 既有 `SOURCE_UPDATER_ENABLED` 預設關閉及 recovery receipt 門檻均保留。未設定新的 Secret，未修改診斷設定、會員表、HMAC、額度、Automation 或正式資料。

## 已實作閉環

| 位置 | 變更及保護 |
| --- | --- |
| `lib/native-publication.ts`（新增） | 在既有 `data_snapshots` 保存兩個獨立 publication head；保留 source、tradeDate、recordCount、contentHash、revision、completeness。檢查市場、日期、去重、整數單位、法人合計及整份資料雜湊。 |
| `lib/premium-batch-writer.ts` | 沿用每批 25 筆、原始輸入 spool、readback、chunk chain、lease。完整候選通過後才發布。重跑不改同日 pointer；同日不同內容需 review；不以舊日期回退 head。TimeoutError / AbortError 正確分類為有限重試。 |
| `lib/premium-data-update.ts` | 已存在的 TWSE 整日資料需整份重新驗證才可建立 head；價格與法人各自處理。慢速官方交易日曆查詢先 checkpoint，再由下一個授權請求取行情，避免堆疊 8 秒日曆與 10 秒行情時限。 |
| `lib/source-update-context.ts` | 僅新增對本 dataset / 本日期 publication head 的寫入能力；其餘表及 Reader 寫入拒絕不變。 |
| `lib/source-update-host.ts` / `lib/source-update-cycle.ts` | 擁有者受控持久化試跑限定 TWSE 價格 / 法人，避免重新觸發已知失敗的 TPEx。沿用原身分、CSRF、限速、recovery receipt、單步 HTTP checkpoint；回傳已驗證 publication。沒有背景永久執行承諾。 |
| `lib/official-daily.ts` | TWSE 官方 `stat` 與真正回傳日期必須正確；不能以請求日期替錯誤日期的回應貼標。TPEx provider 未修改。 |
| `lib/native-published-reader.ts` | 依完整 publication head 讀取，驗證 head → 完整 snapshot generation 及內容 hash。日收與法人日期獨立。保留合法舊快照讀取相容性。 |
| `lib/market-reader-source.ts` | 共用既有已簽章 Reader；回傳發布版本及分資料集日期。新線上報價仍可優先於較舊已發布日，但標記其線上 / 持久化差異，不假裝已寫入 D1。 |
| `lib/native-market-refresh-client.ts` | 只有已驗證發布版本改變才觸發 publication-changed 事件；一般網路成功、重複版本、錯誤、舊日期不觸發。 |

### 發布及中斷恢復語意

1. 輸入 spool 不可公開。每次僅驗證 / 寫入一批，checkpoint 保存進度；chunk 失敗不移動已發布 head。
2. 完成所有 chunks、驗證筆數 / 日期 / checksum 後，先提交完整的 dated snapshot pointer，再以具租約檢查的 monotonic CAS 啟用 head。
3. 第二步失敗時舊 head 不變；checkpoint 重播驗證已提交完整 generation，修復 head，不重抓官方資料或重寫已提交版本。
4. 同日不同內容不自動覆寫。舊交易日仍可保存為歷史，但不能回退目前 head。
5. 法人 canonical 整日快照可先發布，`institutional_daily_history` 的逐股投影再以 checkpoint 補齊；不宣稱投影表全市場同一交易完成。當前法人 Reader 直接使用已驗證的 canonical 快照，歷史期間仍以實際資料完整度為準。
6. 「完整發布版本」不代表「全市場 complete」。來源支援範圍、缺前收、缺歷史等狀態繼續保留 partial；不以部分資料產生完整市場結論。
7. 保留來源與日期、OHLCV、單位、公開範圍及現有 publication gate。沒有把單日報價變成歷史 K、還原 K 或分鐘 K。

## 隔離驗收：真實官方留存樣本，不是正式 Runtime

官方留存檔及其原始 SHA-256 詳見 `native-twse-persistence-round1.json`；HTTP mock 只供重播，未向 TPEx 發送任何正式請求。

- 2026-10-21：TWSE 價格 1,245 筆、T86 普通股正規化 1,079 筆，獨立發布及 Reader 讀回。兩者維持 partial。此數量是解析後既有支援範圍，不是全市場母體。
- 2026-10-22：價格 1,242 筆、T86 跨日累積及故障後續跑通過；測試直接驗證已發布日期推進至 10/22。
- 首日價格 102 個受控 checkpoint 請求、法人 224 個請求（包含逐股歷史投影及既有彙總發布）；不是單一網站請求內迴圈跑完全市場。
- 受測步驟記錄最大 46 個 SQL statements、單一查詢最多回傳 52 個 chunk / metadata rows。**不是正式 Worker CPU / 記憶體 / 1102 驗收**，平台 CPU / 記憶體仍不可測，不能宣稱正式 1102 已解決。
- unchanged Locked v32 真正客戶端程式，透過實際 Source Reader HMAC 實作，讀回相同價格及法人 revision / contentHash；測試 Reader 的 SQLite total_changes 不變，匿名拒絕。傳輸層與會員環境為測試替身，不等於已登入正式網站驗收。

| 驗收要求 | 測試證據 |
| --- | --- |
| 首次完整寫入 | `native-persistence-loop` 真實官方價格 / T86 兩個獨立 publication |
| 同日重跑冪等 | pointer / revision 不變，零官方重取 |
| 來源失敗及逾時 | TimeoutError → retry，舊價格與法人 head 保留 |
| 部分 chunk 寫入失敗 | 注入 chunk commit 失敗，新日不可見，舊日保留 |
| checkpoint 續跑 | 已驗證 spool 續跑，無市場重取；完整 pointer 提交後回應遺失可修復 head |
| lease 競態及權限 | `source-native-updater` / `source-native-open` 原實際 scope 測試，包括租約接管、失效租約拒絕及非市場表拒絕 |
| 防回退與改版 | 舊日不能替代新 head；同日 changed content 必須 review |
| 非交易日 / 尚未公布 | 官方假日日曆 + 週末；有效空回應維持 pending；回應日期不符拒絕 |
| Reader 完整性 | 完整 hash 重驗、破損 chunk 拒絕；法人 head 故障不影響價格 head |
| Source / Locked 一致 | 未改動的 v32 HMAC client 讀取同一完整版本，無 D1 寫入 |
| 不清空既有可信資料 | 來源、checksum、chunk、head activation 故障後舊版本仍保留 |
| 發布事件 | 不同已驗證 revision 才刷新，同版 / 失敗 / 舊日期不刷新 |

### 測試及 Build 結果

- 10 個相關測試檔 **103 / 103 通過，0 失敗**，包含新增閉環和受影響既有驗證 / Writer / Reader / owner controller 回歸。
- `npm run build` Production Build **PASS**。
- `tsc --noEmit` **仍非全綠**：正式基準 144 條、候選 144 條，正規化行號及 D1Database 建議訊息後 **新增 0、移除 0**。既有 Workers type / D1 typings 等基準問題未包裝為本次已修復。
- 初次受影響既有回歸在基準與候選同樣為 69 項中 15 項失敗。修復測試時間依賴、過期 unavailable 斷言、單元層 binding 邊界：只有明確指定 `legacySnapshotUnit` 的演算法單元測試可以繞過唯讀 wrapper；新閉環與 native security integration 使用真正 scope / mutation guards。沒有放寬正式程式的權限或資料驗證。
- 本輪未執行與範圍無關的整套視覺、會員、TPEx 或營收測試。

重跑命令：

```sh
node --test tests/native-persistence-loop.test.mjs tests/native-refresh-client.test.mjs tests/source-native-updater.test.mjs tests/source-native-open.test.mjs tests/native-published-reader.test.mjs tests/original-source-update-recovery.test.mjs tests/data-integrity.test.mjs tests/market-reader-source.test.mjs tests/premium-v25b.test.mjs tests/premium-v25c-source.test.mjs
npm run build
npx tsc --noEmit --pretty false
```

以上皆為開發驗證，不是行情更新服務，沒有改成由本機提供正式行情。

## 下一輪正式啟用的最小條件及順序

唯一外部平台阻礙是：**取得原 Source D1 的受支援完整備份 / 匯出，以及隔離還原權限或由平台執行並提供可核對證據**。需要綁定到同一個 Source / DB，包含全部 schema / indexes / row counts / 交易日及內容摘要；加密保存，完成隔離還原後對帳，不能把 recovery receipt 的宣告當成實際備份。

具備該證據後，仍等待使用者第二輪正式啟用指令；最少操作為：

1. 在全部 Writer 凍結下取得並驗證上述備份 / 隔離還原結果，才配置現有 recovery receipt。無需 migration。
2. 使用既有 Sites 擁有者身分 / CSRF 路由，部署已審查候選並受控啟用 TWSE 價格與 T86。可以沿用原 owner identity，不要求新 API Key；本輪沒有調整任何設定。
3. 選一個已公布交易日，以原 25-row checkpoint 完成，核對 publication / 筆數 / hash / lease / 官方日期，再經 HMAC Reader 比較兩站。不得直接全歷史回補或啟用 Cron。
4. 任一步失敗先關閉 updater，保留舊 head。程式回退至 v61；若正式資料需還原，必須使用已驗證的平台備份 / 還原流程，不能直接將正式庫當隔離測試庫。

## 正式部署現況（沒有發布）

| 站點 | 版本 / Deployment ID | 網址 |
| --- | --- | --- |
| Source / Unlocked | v61 / Revision 23 / `appgdep_6ade8f4b6c9c81919a1f7ce6df3bee25` | https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/ |
| Locked | v32 / `appgdep_6adce9771f9c8191a5f647ea0152c505` | https://stock-lens-deployment-probe.jacky-peggy-6679.chatgpt.site/ |

本輪沒有正式官方新交易日取數、正式 D1 新資料、正式手機畫面或 Worker 資源驗收證據。保留原部署及所有安全開關，等待第二輪指令。
