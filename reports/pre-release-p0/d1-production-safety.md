# D1 正式發布安全 — PLATFORM_BLOCKED

2026-10-30 唯讀查核；沒有執行 SQL、Migration、還原、Save/Deploy、Secret/環境更新。支援案件：#18294961，沒有收到可核對的維運答覆。

| 項目 | 判定 | 證據／限制 |
|---|---|---|
| Source 正式版 | CONFIRMED | Sites get_site/list版本及get_deployment_status：v61 / env_set_revision 23，commit b48b9386bd27cf593d4e4fee3a0a495f71083cdd，部署 appgdep_6ade8f4b6c9c81919a1f7ce6df3bee25 |
| Locked 正式版 | CONFIRMED | v32 / env_set_revision 4，commit 2533646d0405679c83b349ed109b6289c01b2be8，部署 appgdep_6adce9771f9c8191a5f647ea0152c505 |
| Source DB binding | CONFIRMED | 原生read_database_overview精確返回 DB、26個user tables，未省略；未讀任何table rows |
| Locked DB binding | CONFIRMED | overview返回空bindings；hosting.d1=null；會員走既有獨立Gateway，不可指向Source會員表 |
| DB實際UUID、Cloudflare account所有權 | UNKNOWN / PLATFORM_BLOCKED | 工具僅給邏輯binding與table names，沒有provider DB ID/account；build wrangler 00000000-0000-4000-8000-000000000000只是preview placeholder |
| 私人分享 | CONFIRMED | 兩站access_mode=custom，各1名owner、0 groups；不保存owner個資 |
| Writer 預設關閉 | CONFIRMED (configuration/code) | Source環境revision23沒有SOURCE_UPDATER_ENABLED entry；host嚴格要求==='1'且必須owner-private及recoveryReceipt等Gate。未發正式POST，不能寫成正式拒絕測試通過 |
| Automation／診斷 | CONFIRMED | Source既有Automation disabled；Locked無Automation；Source診斷開關0。本輪未更改 |
| local migration與schema | CONFIRMED | drizzle.config.ts：schema=db/schema.ts、out=drizzle-v2；舊drizzle另有SQL，Supabase migrations另屬會員。所有SQL/Drizzle metadata/schema/hosting/package/vite/Worker入口與指定正式基準皆無新增差異；本輪也未變更 |
| Build 行為 | CONFIRMED (isolated) | npm run build→scripts/build-verified.sh→sites-env.sh→有界vinext build；無自動Migration script/pre/postbuild。build/sites-vite-plugin.ts只copy hosting；dist/.openai只有hosting，dist無SQL或drizzle目錄；artifact回歸通過 |
| Sites部署Migration順序 | CONFIRMED (platform contract) | 已讀Sites storage.md：「Sites applies hosted migrations before uploading the Worker」及「A failed deployment can still have applied migrations」。非實際部署實驗 |
| 正式已套用journal／indexes／完整DDL | UNKNOWN / PLATFORM_BLOCKED | overview不提供DDL/index/internal migration journal，不能以26表清單當完整schema證明 |
| 正式pending migration | UNKNOWN / PLATFORM_BLOCKED | 無查詢pending/dry-run工具；Git SQL零變更不代表pending為零 |
| Worker-only/no-migration部署 | UNKNOWN / PLATFORM_BLOCKED | 原生工具未提供可驗證的skip-migration契約；本輪不得用Save/Deploy嘗試 |
| 原D1完整匯出／加密備份／PITR | PLATFORM_BLOCKED | 現有工具catalog僅overview、bounded user-table rows；無一致性export、backup receipt、PITR或時間點操作。逐頁列印rows不是一致性備份，且會暴露會員資料，沒有執行 |
| 隔離還原／逐表對帳／rollback | PLATFORM_BLOCKED | 無原DB備份與支援的隔離restore證據；隔離SQLite/PGlite測試不是正式D1復原證據 |
| CPU/RAM/D1正式配額及1102 | UNKNOWN / PLATFORM_BLOCKED | Sites文件一般128MB isolate；本專案CPU及D1讀寫上限/實際資源未提供。隔離sql/wall metrics不是實際CPU/RAM；不能宣稱1102已正式解決 |
| 安全停止／排空 | CONFIRMED code, PLATFORM_BLOCKED runtime | scheduled inert、owner foreground有限；關閉flag拒新POST、lease守門、12秒/48SQL/128row/25batch；正式關閉需設定部署生效及在途lease核對，本輪沒有執行 |

## 程式端P0結論

已審閱native-owner-persistence-client/native-publication/premium-batch-writer/premium-data-update/source-update-cycle/host/context/monitor/institutional-history-store及實際Worker接線、Vite raw-binding例外與SQL能力邊界。沒有發現模組import即執行D1 mutation；頂層僅Map/Set/WeakMap/AsyncLocalStorage/Proxy或建立閉包。nativeSourceUpdate與nativeBrowserUpdate是唯一受控Writer入口，先檢查預設關閉/Owner或HMAC/CSRF/recovery proof；普通Reader得到allowlist SELECT-only binding。

明確存在的INSERT/UPDATE/DELETE位於Writer、publication activation、nonce與lease/checkpoint函式，不是在讀取時偷偷啟用。GET狀態只SELECT；scheduled是no-op；client是awaited foreground且有400次/8分鐘/pagehide中止，不稱無人值守。legacy institutional refresh/FinMind仍有歷史程式，但實際Source route不派送其更新入口，預設Reader能力會在寫入前拒絕；本輪未恢復任何Writer或FinMind權限。相關拒絕與完整publication隔離測試通過。

程式rollback與DB rollback分開：切回原commit不能撤銷已套用SQL。沒有復原與pending證據，不提出正式放行；不靠修改runtime guard去繞過平台Migration。

## 最小外部操作

由OpenAI Sites託管資料庫維運團隊（現有Case #18294961）提供此project+DB的實際UUID/account歸屬、已套用/待套用Migration、含DDL/index/journal的一致性備份receipt及私密隔離還原逐表對帳，並明確答覆Worker-only發布方式與失敗時DB是否已變更。僅備妥支援文字，不擅自傳送或執行還原。

必要權限是平台託管D1 metadata／一致性export／隔離restore驗證能力，不是猜測Wrangler database_name，也不是再向使用者索取新API Key。備份必須加密並在受限管道保存，不能把正式會員資料上傳GitHub或測試日誌。

SITES_RUNTIME_NOT_TESTED
PLATFORM_BLOCKED
BLOCKED_PRODUCTION_SAFETY
