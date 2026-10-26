# 給 OpenAI Sites 平台支援的單次復原能力請求

提交管道：OpenAI Help Center https://help.openai.com/ 的支援入口，請轉交 **Sites / App hosting / managed D1 維運**。本輪未代使用者發送任何支援訊息。

Sites Settings 的 Database viewer 可用於核對 binding / tables；目前已取得的工具契約**沒有**完整備份 / 匯出 / PITR / 隔離還原功能。不假設管理頁面存在未經確認的 Export / Restore 按鈕。請支援單位確認是否有適用此 Site 的正式管理介面；若無，請由平台執行以下作業或提供受支援且限本資源的操作權限。

## 資源範圍

- Source Site：`appgprj_6ac7d3e5dd448191a733e606cae4b7b2`
- 網址：https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/
- Sites 管理的 D1 logical binding：`DB`
- 正式應用：v61 / Revision 23；`b48b9386bd27cf593d4e4fee3a0a495f71083cdd`
- 呼叫者已具有此 Site owner 身分；沒有原託管 Cloudflare 帳號 / D1 UUID 的可核對 mapping。
- **不要使用**獨立 `stock-lens-market-test` D1；它不是此正式 DB。
- 目前應用 Writer 與 linked Automation 均關閉。請核對並凍結平台其他寫入來源，取得同一一致性時間點。

## 需要平台提供的確切能力 / 權限

1. 確認 Site → 正式 D1 的對應，授權限定此 binding 的一致性完整備份 / 匯出或具同等證據的時間點復原。
2. 讀取完整 schema、索引、trigger / view、已套用 migration journal、所有表的資料及版本。包含必要的系統 migration 中繼資料，不能只匯出行情表。
3. 由平台在不連接正式流量的內部隔離復原環境還原並核對；不要求使用者另建應用資料庫，不將復原環境接至 Stock Lens。若平台只能以新增付費資源處理，請先告知費用，不要建立。
4. 對隔離結果核對 schema / index hash、各表 row count、資料內容 hash、交易日範圍及版本，確認與一致性備份相同。不得修改原 DB 作為還原測試。
5. 加密備份，限制站點擁有者與必要平台維運人員存取；提供備份 ID / 時間點 / 保留期限、驗證 manifest 與可實際執行的原 DB 復原方式。
6. 同時確認此 Sites Worker 的實際 CPU / memory / D1 query / subrequest / invocation 限額與 deployment migration 行為，供單日、小批次試跑使用。

這需要的是**平台託管 DB 的備份 / 復原操作能力**，不是一般 Sites editor、唯讀 Database viewer 或另一個 Cloudflare API Token。請勿在對話貼 Token、Cookie、完整匯出檔、會員資料或資料庫密碼。

本請求不授權恢復正式 Writer / Cron、執行 migration、改動會員資料或直接還原覆寫原 DB。請先提供隔離還原的驗證結果，再由 Stock Lens 擁有者按既有批准範圍進行單日 TWSE 試跑。
