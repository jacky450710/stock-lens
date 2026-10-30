# 發布前 P0 總驗收 — 不解除封鎖

## 交付索引

1. Source原127檔逐檔表：file-audit.md / file-audit.json（原HEAD d7b950e、正式基準b48b9386）。
2. Locked原22檔逐檔表：Locked PR74 reports/pre-release-p0/file-audit.md / file-audit.json（原HEAD6914f83、正式基準2533646）。
3. 三項FAIL修復：locked-fail-repair.md，完整before/after安全日誌及Hash在validation.json / logs/。
4. 正式D1安全：d1-production-safety.md / runtime-readonly-metadata.json；未送的Case18294961補充：sites-support-case-18294961.md。
5. 本報告 + validation.json，修復內容見repair-scope.md。

## 輸入與分支

GitHub開始時重新核對#73=d7b950eda47d1df819665a95f116da5ad0463e0e、#74=6914f83c9ea516157a96dff20d345f2fc5bc1151；沒有遠端新提交，未覆寫任何人工作。Source修復只在fix/institutional-cache-continuation；Locked修復只在fix/locked-institutional-cache-continuation。未改PR base、未Merge，沒有從main搬運舊程式。最終交付SHA以包含此報告之Commit及PR HEAD為準；validation.json保存輸入SHA與精確實測程式Hash，避免自我引用Commit Hash。

## 修復與邊界

已修：混股票/市場的法人歷史合併、假日期可形成完整期間、整日cache被標成新HTTP200、共用stockQuery錯誤碼呈現，以及Locked舊D1會員測試改接現行Gateway。沒有新增Writer/FinMind能力，不改會員/HMAC/額度後端；相關原始FAIL重現與分類均保留。

Shared Hash：institutional-history-client、institutional-periods、institutional-net-ratio、decision-engine、fund-health-beta、stock-chart-state、client-api-error、stock-client-cache、market-reader-protocol、reader-history-validation，共10個檔案兩站SHA-256完全一致。Source producer/Reader與Locked client是不同角色，沒有把Writer/資料庫或外部HTTP模組複製到Locked。

## 本輪實際執行

| 驗收 | 結果 | 限制 |
|---|---|---|
| Source指定相關回歸 | 208/208，0FAIL，0SKIP | 留存官方樣本＋合成故障，不是新官方連線 |
| Source新增邊界、Writer/安全、圖表/還原回歸 | 81/81 | 包含Writer disabled/proof/lease/1102/發布/SQL界線，僅隔離 |
| Source Reader舊契約定向 | 17/17 | 未擴張修復舊新聞/ETF等不相關測試 |
| Source新增整日cache狀態 | 1/1 | 真實留存T86樣本隔離重放；只一次mock上游，兩種cache重用不冒充HTTP200 |
| Source不重複測試合計 | 307/307 | artifact另外重跑4項也通過，不重複加總 |
| Locked相關回歸 | 41/41，0FAIL，0SKIP | 含6期間、4真實Gateway/隔離PG、原三FAIL修復及Reader/權限/HMAC；沒有正式帳號操作 |
| Source build | 通過 | npm run build，實際dist artifact核對 |
| Locked build | 通過 | npm run build |
| Source tsc | 127→127，新增0；exit2 | 全專案TypeScript未通過，不寫成PASS |
| Locked tsc | 137→137，新增0；exit2 | 同上 |
| Source lint | 1668errors/194warnings→1668/194，新增0；exit1 | 全專案Lint未通過 |
| Locked lint | 1300errors/168warnings→1299/168，新增0；exit1 | helper移除一項any；沒有全面處理技術債 |
| git diff --check | 兩站通過 | 本輪及對指定正式基準的差異檢查 |

完整命令與原始日誌SHA及安全gzip日誌在validation.json；外部HTTP預設被執行期guard拒絕。比較基準為輸入精確HEAD的兩個新detached worktree，共用相同node_modules/Node/TS/ESLint版本，不是舊main或不同工具結果。

額外圖表測試會在ignored work/產生4個非追蹤mjs bundle；首次Lint有20errors/8warnings來自這些生成檔，已確認非tracked、僅刪除4個已知生成bundle後重跑相同命令，最終無新增。沒有改eslint設定、忽略新產品錯誤或刪原始測試。日誌不含正式Secret/Cookie/owner個資，巨型bundle data-URL已遮蔽並保留原始log hash。

## 正式發布範圍與安全判定

原Source相對正式v61共127檔、Locked相對正式v32共22檔仍包括先前指定基準的持久化、還原K、TPEx Change及跨日工程，並非只發本輪少量修補。每檔完整commit/目的/引用/副作用/測試/雙站依賴/處置已列，沒有整串cherry-pick或刪除必要資料。必要原始模組KEEP；本輪明確缺陷FIX；正式Writer相關NEEDS_PLATFORM_EVIDENCE；REMOVE=0。

原正式基準至本輪候選沒有新增SQL、schema、Drizzle journal、migration、DB binding、hosting、env、Worker入口、package或build/deploy設定變更。dist/.openai只有hosting，dist無SQL；生成Worker沒有Cron/queue/workflow/migration宣告，client JS沒有server-only Writer/Reader secret binding名字。這是程式/產物證據，不是正式pending migration=0，也不能覆蓋Sites會先套用hosted Migration再上傳Worker的平台契約。

正式Source仍v61/revision23，Locked仍v32/revision4。僅唯讀metadata/表名，沒有讀正式會員rows，更沒有正式D1 SQL/restore/設定變更/Save/Deploy/Writer/Automation啟用。

## 未解除的阻擋

* PLATFORM_BLOCKED：正式D1 actual UUID/account、完整DDL/index/migration journal/pending清單、一致性備份及隔離還原對帳、Worker-only部署與失敗副作用、實際CPU/RAM/D1限制及在途停止證據；需既有Case18294961平台答覆，沒有反覆探索或編造receipt。
* SITES_RUNTIME_NOT_TESTED：本輪修復的實際官方HTTP、跨reload/跨isolate Cache能力及正式60日覆蓋率、正式會員/HMAC流程、iPhone Safari尚未執行；不把SSR/render隔離驗收當手機證據。TPEx完整市場與還原K來源缺口不因本輪測試而恢復。
* 既有TS/Lint仍有技術債；已證明本輪新增0，不宣稱整個專案全部綠色。

下一個必要動作是平台提供復原與Migration安全證據，之後才能另行審核精確候選的正式部署；本輪不提出安全放行，不要求Owner反覆人工測試。

CODE_VERIFIED
OFFLINE_TESTED
SITES_RUNTIME_NOT_TESTED
PLATFORM_BLOCKED
BLOCKED_PRODUCTION_SAFETY

Locked查閱Source D1報告：https://github.com/jacky450710/stock-lens/blob/fix/institutional-cache-continuation/reports/pre-release-p0/d1-production-safety.md 。正式metadata與支援草稿只存Source PR73，不讀取Locked本機D1（該站沒有binding）。
