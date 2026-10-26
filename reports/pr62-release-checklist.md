# PR #62 正式部署與單日 Pilot 檢查程序

本文件是後續批准後的執行程序，**不是本輪正式部署或寫入授權**。所有 Gate 必須逐項保存可核對證據；UNKNOWN / BLOCKED 不能用人工勾選或隔離測試代替。不要執行本地行情更新器、外部 Worker 或新的 Automation。

## 0. 固定資源與回復點

| 資源 | 必須核對的值 |
| --- | --- |
| Repository / PR | `jacky450710/stock-lens` / Draft #62，固定本次已審查 SHA，不以浮動 branch head 替代 |
| Source Site | `appgprj_6ac7d3e5dd448191a733e606cae4b7b2` |
| 正式 Source 基準 | v61 / Revision 23 / source `b48b9386bd27cf593d4e4fee3a0a495f71083cdd` |
| Source Deployment | `appgdep_6ade8f4b6c9c81919a1f7ce6df3bee25` |
| Source 回復 saved version ID | `appgprj_6ac7d3e5dd448191a733e606cae4b7b2~appgver_45e9389a722c8191b30bae9085d4f779`（來自平台回傳，不能推導其他 ID） |
| Source DB | 原託管 logical binding `DB`；preview Wrangler UUID 不代表正式 DB |
| Locked Site | `appgprj_6ad569d4c89c8191a573bd4568f3bcda` |
| Locked 基準 | v32 / source `2533646d0405679c83b349ed109b6289c01b2be8` / Deployment `appgdep_6adce9771f9c8191a5f647ea0152c505` |
| Locked DB | hosting `d1:null, r2:null`；會員仍原 Supabase；市場走既有 Source HMAC Reader |

任何實際版本、binding、audience 或來源 SHA 已不同，停止並更新差異審查。此表不是允許覆蓋後來的新版本。

## 1. 發布前 Gate

| Gate | 執行及證據 | 目前狀態 / 停止條件 |
| --- | --- | --- |
| G1 程式及身份 | 比對 PR 全部 runtime 變更；核對 Source / Locked hosting、owner-private；讀取設定時只保存旗標 / presence，不輸出 Secret | 程式審查 PASS；本輪 owner-only metadata 確認兩站各一個 owner、無其他 viewers / groups |
| G2 原 D1 schema / journal | 平台針對原 Source / DB 提供全部 schema、indexes、已套 migration journal、候選部署 pending list | **BLOCKED**：唯讀 overview 只有表名，不能證明完整 DDL / journal 或 `pending=[]` |
| G3 無部署 D1 副作用 | 核對 schema / migration / build plugin / hosting 與 v61 無差異、tar 無 SQL；平台確認此精確 candidate / artifact 不會自動套未批准 migration | 本地包 PASS；平台結論仍 **BLOCKED**。只憑 Writer=0 或 tar 無 SQL 不准通過 |
| G4 復原 | 全 Writer 靜止時，原 DB 完整加密備份 / 匯出或等效可驗證 PITR；隔離還原，逐表 schema / index / count / content hash / 版本對帳 | **BLOCKED**；測試 SQLite、測試 D1 bookmark、saved application archive 或 `approved=true` 均不算 |
| G5 Writer 關閉 | 目前讀取 env metadata：`SOURCE_UPDATER_ENABLED` 未配置、recovery proof 未配置。隔離測試 Writer=0 / proof missing 拒絕所有寫入入口 | metadata / 程式 PASS；發布後須確認新 Runtime；不改 Reader Secret 或會員 |
| G6 資源條件 | 平台提供實際 Worker CPU / memory / D1 query / request limits；與每批 25、單步 12 秒、48 scoped SQL、query 128 rows、2 MB fetch、1.5 MB spool / 3 MB publish caps 對照 | 正式 **NOT_TESTED**；`wallMs` 不能冒充 CPU，null memory 不能填成已通過 |
| G7 Reader / quota | exact Locked v32 測試、Source signed Reader、匿名 / 錯誤 HMAC / Member 隔離、失敗不扣次、Writer off 仍可讀 verified online / persisted data | 隔離 PASS；正式讀回待發布後核對 |
| G8 產物 / rollback | 固定 tar SHA-256 / manifest、pushed source SHA、舊 saved version ID；無內嵌 env / SQL、無新排程或 storage | 本地 PASS，見 `pr62-final-package.json`；未上傳 / save / deploy |

G2～G4 需要 OpenAI Sites 託管 D1 維運提供正式證據，不自行補一份文字聲明。此輪不再探索備份工具。schema 沒有新增並不表示平台沒有既有 pending migration。

## 2. 可重跑的本地工程檢查（不是正式行情更新）

以下已由代理執行；不用擁有者在 Windows 重跑。候選 runtime 變更後才重跑受影響部分。

```sh
git diff --check
git diff b48b9386bd27cf593d4e4fee3a0a495f71083cdd -- .openai/hosting.json build/sites-vite-plugin.ts drizzle drizzle-v2 db/schema.ts worker/index.ts
node --test tests/native-release-safety.test.mjs tests/native-continuous-update.test.mjs tests/native-persistence-loop.test.mjs tests/source-native-open.test.mjs tests/source-native-updater.test.mjs tests/native-owner-persistence.test.mjs tests/native-refresh-client.test.mjs tests/native-published-reader.test.mjs tests/original-source-update-recovery.test.mjs tests/data-integrity.test.mjs tests/market-reader-source.test.mjs tests/premium-v25b.test.mjs tests/premium-v25c-source.test.mjs tests/source-readonly-isolation.test.mjs
npm run build
node --test tests/native-persistence-artifact.test.mjs
npx tsc --noEmit --pretty false
```

最後一項候選存在 131 條診斷，基準為 144 條；正規化比較新增為 0（仍非全綠），不能當作 typecheck 全綠。Locked 的既有 11 項測試在 exact v32 隔離 worktree 執行，PGlite 不連正式 Supabase。

## 3. Gates 通過後：Writer 關閉部署

1. 再讀 Source / Locked metadata、env Revision、audience / 原私有通道，保存非敏感摘要。核對原 Automation 仍停用。
2. 同步精確 source SHA 至 Sites 託管 source repo。使用支援的 source helper / 原生 source credential；**不要求** `publish_on_push:"private"`。若舊自動 publication window 尚有效，先等待過期或由平台解除；`publish_on_push_accepted:false` 不會取消舊 window，不能猜測 push 不發布。
3. 核對 source repo 的指定 branch HEAD、已審查 SHA、build input 與 tar 全部相符。不能把只有 GitHub branch push 當作 Sites source 已同步。
4. 保留 `SOURCE_UPDATER_ENABLED=0`（或未配置的 default-off）。不動 Owner ID、Reader / HMAC / gateway Secrets、tunnel bindings、membership、Cron。
5. 使用受支援的 Save Version → Deploy Version：

```text
sites_save_site_version({project_id: SOURCE_ID, commit_sha: PINNED_SHA, archive: ABSOLUTE_TAR_PATH})
# 核對 returned source SHA / archive hash；保存 server-returned id 為 CANDIDATE_VERSION_ID
sites_deploy_private_site_version({project_id: SOURCE_ID, version_id: CANDIDATE_VERSION_ID})
```

`SOURCE_ID` 是上表精確值；其他 ID / hash 使用實際回傳值，不自行推算。省略 tunnel_bindings 以保留現有通道，**不要傳空陣列**。只對 pending / building / publishing 查 `sites_get_deployment_status`，保存實際版本號、Deployment ID、env_set_revision 及 literal URL。不可先猜下一個版號。

6. 部署失敗立即停止。即使失敗也先核對平台 migration journal，不能假定 D1 沒有變動。
7. 在 Owner 實際會話或受支援 runtime 訪問下驗證：首頁正常；未登入 / 錯誤 HMAC 拒絕；Writer POST `SOURCE_UPDATER_DISABLED`；Owner GET 可 SELECT-only 監測；官方 quote 與舊已發布快照仍可讀。保存實際 HTTP 結果，不使用本地 Mock 代替。
8. 確認 D1 發布前後 schema / journal 不變，關閉階段沒有應用 D1 writes。上游讀取可能更新既有短期記憶體 / edge cache，這不是 D1 持久化成功。

如果代理仍無法執行私人站點會話，不用重跑 HTTP 診斷或公開測試入口；該項保持 PENDING。必要時只請擁有者進行一次有界的正常站內操作並保存結果。

## 4. 受控單日 TWSE / T86 Pilot

1. 選擇啟用當時 **最近 14 日內、已完成且兩個官方資料集都已公布**的單日 D；不寫死 10/20、10/21 或 10/22。若 T86 尚未公布，保留等待狀態，不能挪用其他日期宣稱同日成功。
2. 由真正備份 / 隔離還原結果建立既有 recovery receipt，檢查 Site ID、scope、全 Writer 凍結、一致性 hash、schema hash、cipher hash、restored hash 相等及有效期限。receipt parser 只檢查結構，**不能自己證明還原做過**；G4 仍須外部實證。
3. 只設定該 Source 的 `SOURCE_UPDATER_PILOT_DATE=D`、經實證產生的 `SOURCE_UPDATER_RECOVERY_PROOF` 與 `SOURCE_UPDATER_ENABLED=1`；proof 受 server-side 設定保護，依平台要求標記機密。不新增 backend Writer key，不改任何原 Secret。
4. 重新部署已保存的候選版本以套用新 Revision；只有設定值更新不代表 Runtime 已啟用。
5. 由已配置的 Site Owner 正常會話開啟 Source，經現有 CSRF 路由自動跑 check / continue。保留 400 次 / 8 分鐘上限，不把一輪操作理解成單一長 HTTP 任務。關站不會繼續；若到上限，保留原 checkpoint，由下一個授權前景視窗接續。
6. 價格、T86 各自核對完整 generation、publication head、D、normalized recordCount、contentHash、revision、source。hash 比較的是已驗證正規化資料，不可拿它與原始 HTTP bytes hash 混比。原始筆數、支援範圍及排除情況另外對帳，partial 不代表全市場 complete。
7. 核對逐日存檔、法人歷史投影、工作游標及最後發布時間。canonical T86 可早於逐股 materialize 完成；不能因此聲稱全部歷史期間已補齊。
8. Source `/api/data-status` 與 Locked `/api/data-status` 核對同一 `publishedDatasets` 的 D / count / contentHash / revision。用既有合法會員會話做只讀 quote 核對；不要呼叫會扣次的完整分析 POST、註冊帳號、變更會員權限或額度。
9. 正常 quote 可能優先顯示比 Pilot D 更新的官方線上日期。分開驗證 online quote 日期及持久化 publication 日期；不能將新線上報價誤認為 Pilot D 已持久化，也不能為了對齊日期強迫回退。
10. 若兩站 quote 日期不同，確認快取與來源日期，不能靠修改顯示日期通過。保留 Owner / 會員 / HMAC，禁止用 Unlocked 模式繞過 Locked。
11. 正式觀測日誌與 Owner metrics 記錄每步 wall / SQL / request status / resource outcome。平台提供真實 CPU / memory 時才填寫；若沒有，標記不可量測並取得平台限額依據。本次無 1102 不代表永久不會發生。
12. Pilot 收尾將 Writer 關閉並部署套用，核對拒絕及在途工作排空。Automation 維持停用；日常追補、背景任務不是本輪批准的隱含延伸。

正常只讀會員會話可能使用既有 Gateway 防重放 metadata；不得變更會員帳戶或試用 ledger。沒有可用會話 / Runtime 訪問時，該正式驗收保持 PENDING，不能偽造 Cookie 或 Header。

## 5. 立即停用、排空與回復

1. 停止 Owner 前景續跑，取消瀏覽器未完成請求。這不保證伺服器上已送出的 batch 被取消。
2. 將 `SOURCE_UPDATER_ENABLED=0` 並透過受支援流程部署保存版本以套用 Revision；核對新 Deployment 成功及 Owner POST 拒絕。若部署失敗或新請求仍可寫，停止後續發布 / restore，交由平台凍結 Writer。
3. 核對 Automation 仍停用。不要只看 env UI 就宣稱 Runtime 停用。
4. 資料集 lease 90 秒、coordinator lease 20 秒，單步 capability budget 12 秒；等待租約結束只是下限，**不是排空證據**。需結合平台 active invocation / D1 in-flight batch 狀態、lease、近期 write logs 確認舊 isolate 不再寫入；不能證明靜止就不執行還原。
5. 若只是程式回退，部署上表原 v61 saved version，保留目前 Writer=0 的環境 Revision及私有通道。記錄實際 env_set_revision / Deployment ID；同樣先確認不會重套 migration。
6. 程式回退不會回復 D1。新增但可信的逐日存檔與 head 不盲目刪除；新舊 schema 相同不需要反向 migration。
7. 只有確認資料損壞、取得另行批准且所有 Writer 靜止後，才由平台依 G4 已驗證程序還原原 DB。還原後重做 schema / index / count / hash / 日期 / Reader 對帳。不能用 DROP、清表、刪 checkpoint 或更換 Pilot 日期作回復。
8. 1102 / resource_exceeded 保持停止，換日期 / 工作 ID 不構成 review。不能用修改 metadata、假 receipt 或放寬驗證通過安全 Gate。

## 6. 完成定義

只有真實部署、Runtime Writer=0 驗證、單日實際寫入 / 兩站讀回及安全停止都有證據，才記錄正式試跑 PASS。未驗收的 CPU / memory、無人值守背景更新、全市場完整性與完整歷史 K 均不得隨 Pilot 一起宣稱完成。

Locked 無實際程式變更，**不重新部署、不增加版號**。現有市場資料由 Source 更新後經同一 Reader 取得。
