# Premium Locked Phase 2B — 本地準備、平台能力與驗收報告

日期：2026-10-19（Asia/Taipei）。唯一基線：`7c26f0f416e6831e0ae0adea7d72bf3c76dd0d73`。
分支：`feature/premium-locked-phase2b-readiness`，從 Phase 2A 建立，未合併至正式分支。

**結論：Phase 2C 目前 blocked。** 本地計畫與測試通過不代表跨 Site D1、發布權限、正式會員代理或新站出網隔離已通過。

## A. 跨 Site D1：尚無受支援途徑的證據

- Sites 現有 hosting contract 只有邏輯 `d1` binding 名稱，由平台佈建／連接；現有工具沒有指定既有正式 D1 UUID 或建立跨 Site D1 binding 的介面。兩個 manifest 都叫 DB 不代表共用資料庫。
- 公開 Sites 文件沒有提供可核實的跨 Site 託管 D1 共用／匯入既有 database UUID 程序。本輪未取得平台肯定答覆，因此狀態為 **unverified / blocked**，不是斷言平台永遠不支援。
- 一般 Cloudflare Workers 的 D1 binding 需要基礎設施擁有者權限；Workers service binding 是另一種能力。這些能力不等於 Sites 已開放給網站擁有者，也不授權操作 OpenAI 託管帳戶。
- 既有 Locked `lib/membership.ts` 直接操作本 Site 的 DB，沒有獨立會員 RPC。Premium Source 只代理市場資料，不能當成會員資料服務。

官方依據（本輪查閱，只有官方來源）：

- https://help.openai.com/en/articles/20001339-creating-and-using-chatgpt-sites
- https://developers.cloudflare.com/d1/worker-api/
- https://developers.cloudflare.com/d1/get-started/
- https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/

## B. 最安全的單一會員來源候選架構

建議保留一個會員權威服務與原會員 D1；新站只作 BFF 與分析 UI，不複製 members、密碼、Session、額度或 admin 資料。

```text
瀏覽器 → 新站同 Origin BFF → 經個別客戶端認證的會員權威服務 → 原會員 D1
                         → 精確授權的市場 Source Reader（只讀可信市場資料）
```

這是**設計候選**，沒有實作／部署會員 RPC。若以舊 Locked Worker 作權威服務，必須先修復它的發布／模式問題，再另行授權修改與驗收受保護 RPC；目前禁止修改原站，因此不能宣稱服務已存在。

### Session、CSRF、CORS 與服務認證

1. 新舊 hostname 不自動共享 host-only Cookie。要求重新登入，不能搬移 Session、放寬 Domain 到 `chatgpt.site`、改存 LocalStorage 或讓 JavaScript 接觸會員 bearer。
2. 瀏覽器只呼叫新站同 Origin API，沿用 HttpOnly／Secure／SameSite=Strict；狀態修改必須 exact-Origin 檢查。SameSite 不能代替 CSRF 驗證。
3. 不開放瀏覽器直接跨 Origin 呼叫中央會員 API，不採 `Access-Control-Allow-Origin:*`＋credentials。後端之間 HTTP 呼叫不靠 CORS 授權。
4. 新站 BFF 與中央服務使用個別 client 身分、獨立 server credential、明確 audience、時效、nonce 與 method/path/body 綁定簽章；中央服務仍需驗證真正的會員 Session。不可相信 x-user-id、x-role 或新站前端宣稱的 admin。
5. 新站 Session 必須由中央服務簽發且綁定 client audience，登出／撤銷／過期由中央生效。現有 email_sessions 僅保存 token_hash、member_id、expires_at；現行 Session 沒有跨 client audience 契約。是否能不改 Schema 實現安全 token envelope 需另行設計／授權，尚未驗證。
6. 不可把 Premium Data dispatch／同步金鑰當成會員服務授權。登入與使用量操作要有獨立 scope、節流及可稽核的 idempotency key；市場 Reader 不可取得會員／Admin／Writer 權限。
7. 所有扣次以單一帳本的 member_id＋stock_id＋trade_date 唯一鍵與原子 D1 batch 為準。前端不另外維護 used 計數，網路失敗時不得自動發出第二次無識別的扣次。

### 備份、恢復與相容性

- Cloudflare 原生 Time Travel／SQL export 能力有官方文件，但本輪未取得 Sites 託管會員 D1 的 UUID、可用 bookmark 或操作權限。不能將一般 D1 文件當作 Sites 備份已可用。
- 原公開市場資料匯出 allowlist 不包含會員資料，不能拿來證明會員備份完整。
- 正式方案需先取得授權的完整會員資料一致性快照／平台復原點，私人加密保存並分離解密權限；members、帳戶、Session、分析紀錄、額度／membership_periods、admin_actions 必須同一一致性範圍。
- 還原只能在隔離且受保護的測試環境，核對完整 Schema、PK／unique／FK、migration journal、筆數、checksum、餘額、角色及帳戶關係；停寫或不可變版本證據不足就不能認定一致性。
- 本輪只對合成 SQLite 完成 VACUUM 一致性副本 → 唯讀重開 → schema／rows／integrity_check／FK／SHA-256 對帳。不是正式 D1 備份、不是正式回復演練。
- 不套用既有 migration 至正式 D1；其中有資料轉換 SQL，不能把重新發布視為無資料影響。

官方備份依據：
- https://developers.cloudflare.com/d1/reference/time-travel/
- https://developers.cloudflare.com/d1/best-practices/import-export-data/

## C. Sites Unauthorized 與合法發布能力

本輪只重讀既有記錄，沒有發起部署：

| 欄位 | 平台回覆 |
|---|---|
| Site | `appgprj_6ac832f53dc48191aba115ae4ad6a064` |
| 目前版本／角色 | v20／owner |
| 狀態／停用標記 | active／無停用標記 |
| 存取模式 | custom；未更改 |
| 失敗 deployment | `appgdep_6ad4e13f191081919e238afc5bde5c56` |
| saved version | `appgprj_6ac832f53dc48191aba115ae4ad6a064~appgver_8d3592fd25a08191b554fffe557eb761` |
| 結果 | failed／Unauthorized／環境 revision 13 |
| 錯誤時間 | 2026-10-18 23:10:20（Asia/Taipei） |

這證明帳號可讀該 Site 且平台辨識為 owner，不證明擁有所有工作區建立／發布權限。現有工具沒有提供選中 Workspace UUID／角色政策或失敗的內層權限檢查結果，無法分辨 session、工具、RBAC 或發布後端服務憑證失效；不能猜測。

平台支援 Save a version → Deploy a version；這是能力／流程存在，不是本帳號現在成功發布獨立測試站的證據。本輪禁止建立／部署，故無此遠端實證。沒有可核實的專用「Sites 部署 OAuth 重新授權」入口；不得拿 GitHub token、Fugle key 或網站訪客存取權代替。

合法下一步：Workspace 管理員唯讀核對目前帳號與 Sites／預定 audience 權限；若權限正常，向官方支援提供上述 Site／saved version／deployment ID、時間、錯誤與原 URL，請求後端查明原因。由管理員依正式流程處理，不由本分支修改 RBAC。沒有新證據前不重試既有 Unauthorized 發布，也不建立新站規避。

官方依據：
- https://help.openai.com/en/articles/20001338-managing-chatgpt-sites-for-your-workspace
- https://help.openai.com/en/articles/20001339-creating-and-using-chatgpt-sites
- https://help.openai.com/en/articles/6614161-how-can-i-contact-support

## D. 本輪隔離程式與新站身分準備

新增 `planning/premium-locked-phase2b.ts`，**未接入 Worker／API／Vite**：

- 固定 Phase 2A 基線、premium-locked 身分、locked 模式及 owner-private 隔離目的。
- 新站 ID 保持 null，沒有捏造或借用 ID。拒絕原 Locked／Source／原 V2 所有正式目標。
- 僅允許合成會員與隔離 DB 計畫；正式會員重用、正式 Source、外部行情、Writer／Cron／同步及 remote migration 全部禁止。
- Cookie 必須 host-only、Secure、HttpOnly、Strict；不允許 browser cross-origin RPC。
- 即使輸入 JSON 聲稱 deploymentReady／platformVerified，也不能把輸出改成 true。
- Source 新 client 精確授權函式只產出 `proposal-only / enabled:false`，沒有發出 credential、授權或請求。舊 Source 身分、簽章與 dispatch 機制完全未改。
- 新 Site 的實際 manifest／隔離 DB binding／禁止正式出網的測試 artifact 都必須在 Phase 2C 另行授權後核實。本計畫不是已完成的 runtime egress firewall。

正式市場 Reader 的未來改動必須逐 client 登錄精確 Site ID、Source ID、read-only scope、獨立憑證與 audience；保留舊 client，不能把 `hosting.project_id === oldLockedId` 改成任意 Site 均可通過。既有 60 分 Reader／fundamental Reader 綁定舊 ID 的限制保持不變。

## E. 本地測試、Build、Typecheck 與功能回歸

真正執行：

```sh
node --test tests/locked-phase2b-plan.test.mjs tests/locked-phase2b-ledger.test.mjs tests/locked-fail-closed.test.mjs tests/locked-worker-boundary.test.mjs tests/locked-home-boundary.test.mjs tests/premium-admin.test.mjs tests/premium-shared-60m-display.test.mjs tests/premium-v28.test.mjs tests/cdp-hour-summary.test.mjs tests/premium-v26-locked.test.mjs
node node_modules/typescript/bin/tsc --noEmit --incremental false
npm run build
```

結果：**88 tests／88 pass／0 fail**。Typecheck：145 個基線既有診斷，新增 0；整體仍未通過。Production build：本地通過，未部署。

- 本輪新增計畫測試 7 項、單一帳本／合成恢復測試 5 項。
- 沿用真實會員 SQL，僅將 DB 注入記憶體 SQLite；測試另有 cookie／重新登入、跨 Origin 修改拒絕、Header 偽造、額度並行與同日重複、schema／FK／SHA-256 檢查。
- 兩個 Origin 的帳本測試刻意共用一個合成 DB。這是「單一權威來源」條件測試，不證明 Sites 跨站 DB 或會員 RPC 已支援。
- Phase 2A 的所有模式、22 API 拒絕、Worker／首頁、Admin UUID 與 Session 保護回歸重跑；60 分圖表實際 renderer／MA60、CDP 引擎／V1、簽章熱力圖 member guard／正常讀取也重跑。
- 以舊 v20 檔案對照：UI、熱力圖、CDP／MA／normalizer、Source Reader 等仍沿用原有版本；Phase 2A 的有意權限差異是設定異常一律拒絕、匿名市場 API 拒絕、管理性刷新需 Admin、private/no-store。不能把這些安全限制列為需要還原的 UI 退化。
- 本輪對 Phase 2A 的正式 runtime 檔案 **0 修改**。不新增遠端來源呼叫、額度邏輯或 Auth endpoint。
- 未做正式網站手機操作、真實 Fugle／Yahoo 取數、正式會員操作、正式 D1 readback、平台新站發布；沒有將 fixture 成功當作上述項目通過。

## F. 最小權限設定清單（名稱，不含值）

| 使用階段／用途 | 名稱 | 最小權限與限制 |
|---|---|---|
| 隔離會員驗收 | `STOCK_LENS_MODE` | Locked artifact 只能 locked；不從正式站讀取或複製設定 |
| 隔離合成 Admin | `MEMBERSHIP_ADMIN_MEMBER_ID` | 僅隔離 DB 的合成會員 UUID；不能複製正式管理員指定值 |
| 市場 Reader，未來授權後 | `PREMIUM_DATA_UPSTREAM` | 指向核實的唯一 Source；隔離階段不啟用 |
| 市場 Reader，未來授權後 | `PREMIUM_DATA_DISPATCH_TOKEN` | 僅允許存取核實 Source；不得用於會員代理 |
| 市場 Reader，既有契約相容性審查後 | `PREMIUM_DATA_SYNC_KEY` | 不能直接複製現有廣泛同步金鑰給新站；需另審個別 client 的只讀簽章契約 |
| 擬議個別市場憑證，尚未實作 | `PREMIUM_SOURCE_READER_CLIENT_KEY` | 新 client 的 read-only grant；Source 尚不讀取此名稱，不能設了就宣稱可用 |
| 擬議會員服務，尚未實作 | `MEMBERSHIP_AUTHORITY_URL`、`MEMBERSHIP_SERVICE_CLIENT_ID`、`MEMBERSHIP_SERVICE_CLIENT_KEY` | 客戶端專屬；僅登入／Session／授權／idempotent usage，禁止任意 member ID／角色或通用 SQL／Admin scope |
| 郵件，另行驗收時 | `RESEND_API_KEY`、`AUTH_EMAIL_FROM` | 由會員權威服務持有；合成測試禁用實際寄信 |

本輪完全未讀取正式 Secret。隔離階段不需要正式 Fugle key、正式市場讀取金鑰或會員服務金鑰。新站原則上由 Source 提供驗證後 60 分資料，不自行呼叫 Fugle；`FUGLE_API_KEY` 不作新站預設需求。既有 Source 的 `INTRADAY_SOURCE`、`INTRADAY_FUGLE_FALLBACK`、`INTRADAY_FUGLE_CONTRACT` 保持不變。

## G. Phase 2C 與正式切換前條件

### 可批准的 Phase 2C 最小範圍（尚未批准／執行）

1. 平台證明目前帳號／Workspace 可建立與私有發布，或官方解決 Unauthorized；保留同一受支持流程，不繞過政策。
2. 明確授權建立唯一隔離新 Site 與必要的獨立合成 DB；確認新 ID、owner-private、不是任一正式 ID、DB 不是正式 DB。
3. 新測試 artifact 必須有已驗證的合成資料 adapter／出網隔離，不能只靠本地 planning JSON 關閉正式取數；不注入正式 Secret，不連 Source，不啟動任一 job。
4. 核對 manifest、憑證清單、schema/migration 對空白隔離庫的影響。原 manifest 仍指向原 Locked，禁止直接拿去發佈。
5. 使用已存在的 Save version → Deploy version 流程；核對 saved SHA、audience、目標 DB、error details。失敗即停；首次新站沒有可回退的舊版本，應停入口，不把程式回退當 D1 恢復。
6. 私有新站用合成會員驗收登入／未登入／錯誤模式／Admin／五次額度／重複與並行扣次，確認沒有正式庫或 Source 請求；完成後再申請下一階段資料接通授權。

### 正式接通與切換（不包含在 Phase 2C 的預設授權）

- 單一會員權威的合法資料存取路徑、備份／隔離恢復與 schema 相容性成立。
- 新 client 會員 Session audience、CSRF、服務憑證／節流／重放與 idempotency 驗收；兩入口同會員同股票日期不重扣，餘額一致。
- Source 對新精確 Site ID 的只讀授權與市場 scope 隔離；相同日期的行情、60 分、MA60、CDP／共振、熱力圖一致。
- 老站與新站切換期間只有一個額度帳本；需重新登入，不複製 Session。Admin UUID 維持同一權威資料內的既有帳號，不使用 Email bootstrap。
- 回復：停新站入口、撤回 client grant、撤回導流；只有舊站已證明 Fail-Closed／會員隔離正常才可恢復導流。若資料已改，需獨立資料復原程序，不清 D1、不重播 migration、不恢復更新排程。

## H. 尚未滿足／Phase 2C 資格

**目前沒有資格宣稱可部署：blocked。** 未取得：精確新 Site／Workspace 建立發布授權、可用隔離儲存與出網控制 artifact、跨 Site 會員資料路徑、正式會員備份／恢復權限，以及 Source 新 client 授權。已完成的本地程式／測試可提交審查，但不能把 offlinePlanValid 當 deploymentReady。

## 變更檔案

- `planning/premium-locked-phase2b.ts`
- `tests/locked-phase2b-plan.test.mjs`
- `tests/locked-phase2b-ledger.test.mjs`
- `docs/premium-locked-phase2b-readiness.md`
