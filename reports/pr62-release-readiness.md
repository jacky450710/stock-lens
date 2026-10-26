# PR #62 正式啟用準備報告

審查基準：`738e4529bc8f781491e19ab36af53dafdfbcabc3`；完整部署差異以正式 v61 `b48b9386bd27cf593d4e4fee3a0a495f71083cdd` 比較。本輪未部署、未修改正式 D1、Secret、設定或 Automation。結論：**程式安全審查 PASS；正式發布／寫入 BLOCKED，等待平台證據。**

## 1. PR #62 是否通過程式安全審查？

**PASS（已審查範圍與隔離回歸）。** 審查中發現兩項真正缺陷，已最小修正：

- `lib/premium-data-update.ts`：已重現先前 Pilot 的 `resource_exceeded` 可以被新日期 Pilot 或一般工作繞過。現在同資料集跨工作檢查資源停止狀態，在新市場 lease、spool 或上游請求前拒絕；不阻塞獨立 T86。拒絕仍可能記錄已授權的 nonce／協調 metadata，不能稱所有 D1 mutation 為零。
- `lib/official-calendar.ts`：原官方交易日曆直接 `response.json()` 沒有大小限制且預設跟隨轉址。現在沿用既有官方 fetch，8 秒期限、2 MB header／stream 上限與受限同源轉址，超限不保存日曆。

未更改會員、HMAC、額度、Secret、TPEx、還原／分鐘 K、圖表或 schema。161 項不同測試通過（Source 146、Locked v32 11、產物 4），Production Build PASS。TypeScript 基準 144 條、候選 131 條，新增 **0**；不能宣稱整個專案 TypeScript 全綠。見 [機器驗證紀錄](pr62-final-safety-verification.json)。

## 2. 正式部署是否可能自動異動 D1？

**尚無法排除，因此目前不可發布。** PR 沒有新增 migration／schema／hosting 變更，本地部署 tar 沒有 SQL 或 migration payload；但 Sites 的平台部署流程可能在上傳 Worker 前套用尚未執行的既有 migration，失敗部署也不保證 D1 未變。

目前只取得原 `DB` 的 27 張表 overview，未取得完整 DDL、索引、migration journal 與精確候選的 pending migration 清單。Writer 關閉只阻止應用程式寫入，不能取代平台部署 migration 的保證。必須由 Sites 確認 `pending=[]` 或提供同等可驗證證據。

## 3. 哪些條件已通過？

- 正式 Source／Locked Site 身分、Source `DB` binding、Locked 無 D1 binding，以及兩站 owner-only 存取 metadata 已核對。
- 正式設定 metadata 顯示 Writer 未配置（預設關閉）、recovery proof 未配置、原 Automation 停用；未讀出 Secret 明文。
- 缺少有效 recovery proof 或 Writer 關閉時拒絕寫入；Reader、會員與 HMAC 契約維持原樣。
- 隔離測試使用留存官方資料，證明 Writer 關閉且 proof 缺少時，舊 publication 仍可讀、官方線上讀取仍可用，原 head 不變且 D1 total_changes 為零。
- checkpoint、25-row 批次、冪等、防回退、完整版本發布、雙站 Reader 相容與失敗不扣次回歸通過。這些不是正式 CPU／記憶體或備份驗收。
- 本地 Sites 部署 tar 共 43 檔、SHA-256 `a93eccf0be70d1fcdb5e4c5fd6a84f851810a01ade89eb00c06c83192e9141ed`；無 SQL、`.env` 或 migration，前端 JS 無檢查的 server-only binding 名稱。見 [封裝 manifest](pr62-final-package.json)。未上傳／Save Version／Deploy。
- 已保存平台回傳的舊 v61 saved version ID，具體停用、排空、程式回復流程見 [release checklist](pr62-release-checklist.md)。程式版本不是 D1 備份。平台 archive 下載未獲授權，未宣稱完成正式二進位逐檔比對。

## 4. 哪些仍等待 OpenAI Sites 平台？

1. **原 Source D1 完整備份與隔離還原／對帳證據**：schema、索引、全表筆數、內容摘要、版本及一致性時間點；不能用測試 SQLite 或其他 D1 代替。
2. **部署 migration 證據**：原 DB journal、pending 清單及精確候選部署不會套用未批准變更的確認。
3. **正式 Runtime 限額與驗證能力**：CPU、記憶體、D1／請求限制，以及錯誤時可確認舊 invocation／在途 batch 已排空的方法。隔離 wall time 不代表正式 CPU，未出現 1102 不代表已永久解決。

這些是同一原 Sites 託管環境的維運證據，不需要新增服務、資料庫、API Key 或 Windows 操作。正式 Runtime 試跑、真實寫入與部署後 Reader 驗收仍為 **NOT_TESTED**。

## 5. 外部限制解除後能否一輪指令完成正式試跑？

**有條件可以完成同一輪受控操作；不是一個長 HTTP 請求，也不保證無人值守。** [檢查程序](pr62-release-checklist.md) 已列出：核對所有 Gate → Writer 關閉發布精確候選 → Reader／原功能核對 → 單日、TWSE／T86 分開 Pilot → head／hash／筆數／日期對帳 → 兩站讀回 → Writer 關閉並確認在途排空。

沿用每步有限工作量、25-row checkpoint、400 次／8 分鐘前景續跑上限。達上限保留 checkpoint，必要時在同一批准範圍接續；不承諾一定一個視窗跑完。尚無已驗證可靠的無人值守後端續跑契約，維持 `BACKGROUND_NOT_SUPPORTED`／前景方案；不以瀏覽器 timer 冒充背景排程。正式 Automation 仍不在本輪啟用範圍。

Locked 沒有實際程式變更，**不需部署或同步版號**。既有 v32 經 Source HMAC Reader 讀新 publication。

## 6. 最少需要擁有者親自做什麼？

- 由既有 Sites 維運支援管道取得上述原 DB 復原、migration 與 Runtime 證據；如有費用／新增權限，先確認，不自動購買。
- 證據齊備後，對精確候選及單日 Pilot 給一次正式執行批准。本輪只準備，不能視為啟用授權。
- 若代理仍無受支援的私人會話存取方式，僅需一次既有 Source owner 站內前景啟動／保留頁面，以及現有 Locked 會員只讀驗收；不需要重設金鑰、Windows 指令或重跑診斷。不能取得會話的項目保持 PENDING。

| 正式網站（本輪未變） | 版本 | Deployment ID | URL |
| --- | --- | --- | --- |
| Unlocked | v61 / Revision 23 | `appgdep_6ade8f4b6c9c81919a1f7ce6df3bee25` | https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/ |
| Locked | v32 | `appgdep_6adce9771f9c8191a5f647ea0152c505` | https://stock-lens-deployment-probe.jacky-peggy-6679.chatgpt.site/ |

本輪沒有新增可信交易日、沒有正式 D1 寫入或 Runtime 資源驗收；不將程式準備完成宣稱為每日更新已啟用。
