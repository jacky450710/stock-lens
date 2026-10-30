# Locked 三項 FAIL：重現 → 分類 → 修正 → 回歸

輸入候選 #74 6914f83c9ea516157a96dff20d345f2fc5bc1151；對照 #67 e6da16c7faa2554da91028c95089d55df938dbf8。相同 Node24.19.0、esbuild、TypeScript5.9.3、ESLint9.39.4與同一依賴樹；禁止外部HTTP。

原命令：`node --test tests/locked-fail-closed.test.mjs tests/locked-worker-boundary.test.mjs tests/locked-v2-json-errors.test.mjs`。兩基準都是5tests：2PASS、3FAIL（前兩檔在宣告測試前setup即崩潰，不能說裡面的安全測試已執行）。修復後同命令20/20，並已通過Locked完整相關41/41。

| 原FAIL/完整名稱 | 原斷言及輸出 | 根因與首次可追溯版本 | 分類 | 修改與新契約 | 結果 |
|---|---|---|---|---|---|
| tests/locked-fail-closed.test.mjs（檔案setup；內含11項安全契約） | line17 `member.createAccount(...)`；TypeError: member.createAccount is not a function。預期建立本機D1會員後測拒絕/額度，實際根本沒有執行到斷言 | b048086be18177acad6d3ee02923a5ed7a91a517 已切換Site→signed Gateway→PostgreSQL並移除local-D1會員API；測試仍使用舊runtime/config/account表 | TEST_OBSOLETE | 不恢復createAccount，也不把D1補回Locked。改用新securityFixture，實際Site adapter、Gateway handler、已存在PG migrations在記憶體PGlite中測試。維持11項安全主題；以原source Gateway契約作為依據 | 11/11 |
| tests/locked-worker-boundary.test.mjs（檔案setup；原5項Worker契約） | line7 `m.createAccount(...)`；同一TypeError。原預期Worker在invalid/anonymous/forgedadmin時零副作用 | 同一b048086會員契約改版；舊測試還要求internal shortcut走簽章guard，實際現在整條固定503停用 | TEST_OBSOLETE | 仍bundle真正worker/index.ts，只替換vinext router與cloudflare環境；建立真實Gateway session。保留5個主題並加module import/scheduled inert第6項。匿名API401、invalid配置503、會員admin403、固定disabled internal503；不以任一非200概括通過 | 6/6 |
| tests/locked-v2-json-errors.test.mjs — client displays the safe ASCII code alongside the original message without guessed recoding | `assert.rejects`要求status401、errorCodeLOGIN_REQUIRED、message「請先登入 [LOGIN_REQUIRED]」；實際message只有「請先登入」，堆疊在stock-client-cache→stockQuery | 71cc9d4c06c5e876c40295bdf6202884602703bc 的 partial-analysis改動退回直接Error(data.error)，正式v32與#67已存在 | PRODUCT_DEFECT | Source/Locked stockQuery都沿用apiErrorMessage；Source補入相同helper，helper用unknown輸入避免新增any lint。原錯誤測試斷言完全保留，新增拒絕不快取/不可信錯誤碼不顯示兩項回歸 | 原檔3/3；新共用測試2/2 |

## 為何不是刪除或放寬安全測試

* 舊fail-closed仍11個主題：精確mode/immutable身份、所有registry配置拒絕、anonymous/expired/forged session、零額度/停權/過期、forged admin、CSRF/錯密碼、同日同股八並行一次扣額、一額度四股票原子競態、未知API拒絕/no-store、所有實際路由註冊、所有實際handler在資料/快取/Source之前拒絕。
* 23個實際route全部核對；其中member-postgres是既有相容alias。只有精確的 `export {GET,POST} from '../member/route'` 才允許沿原member wrapper核對，實際alias handler同樣執行拒絕測試，沒有將它排除。
* 現行Gateway安全需要nonce/rate-limit metadata寫入，因此「所有Postgres total_changes都為零」不是正確的會員契約。新fixture允許真實Gateway檢查nonce，但逐次比對會員role/status/credits/停權/到期及analysis ledger/history、Source呼叫及D1 access；拒絕不能改會員權限、扣額或呼叫Source。
* Fixture的D1 getter直接throw，Source外部呼叫直接拒絕，只有固定既有Gateway URL能進隔離handler。全部登入/register只用synthetic.invalid帳號及明示測試secret；不是正式Supabase、正式會員或新的外部服務。
* 現行四項Gateway回歸包含真實RPC HMAC/audience/過期timestamp/nonce重播/假session/admin拒絕、五額度原子消耗、Source503/資料不完整/錯價不扣次、合法重試去重。本輪補上Source cache已暖後logout仍401、沒有新Source呼叫或扣額。
* 正式membership、locked-request-access、HMAC client/protocol、Gateway handler/SQL migration均未修改。沒有為測試恢復Writer或使用FinMind。

完整原始stack trace（巨型data-URL bundle已遮蔽）、兩基準的完整輸出及修復後日誌保存在 logs/ 與 validation.json 的hash清單。舊測試失敗是本輪確實處理的問題，不以「既有」忽略。

所有結果只屬CODE_VERIFIED / OFFLINE_TESTED；沒有正式Sites登入、HMAC端到端或Safari驗收，維持SITES_RUNTIME_NOT_TESTED、PLATFORM_BLOCKED、BLOCKED_PRODUCTION_SAFETY。
