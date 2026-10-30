# Case #18294961 — 待送支援補充（未傳送、未收到答覆）

Source project appgprj_6ac7d3e5dd448191a733e606cae4b7b2，logical binding DB。正式v61/revision23；本次僅申請維運資訊及受控備份/隔離還原驗證，不授權覆寫、清空或還原正式DB，也不授權Writer。

請Sites託管D1維運團隊提供：
1. 此project/DB的真實database UUID及帳號歸屬、已套用migration journal與精確pending清單（含hash）；不要僅回覆Git沒有新增SQL。
2. 可使用的一致性唯讀完整備份／PITR方式、schema/index/journal/逐表資料範圍、加密存放與完整性receipt；不得把明文會員資料寄送或附在GitHub。
3. 官方支援的隔離還原程序與逐表筆數/hash/完整性對帳結果，確認不覆寫原正式DB。
4. Save／Deploy是否會套用已有pending Migration？是否先於Worker上傳？部署失敗時SQL是否可能已生效？
5. 是否有明確、受支援且可驗證的Worker-only／skip-migrations發布方式及dry-run？程式rollback與DB rollback各自如何執行？
6. 本project CPU/RAM/D1實際配額、1102觀測與Writer停用後在途工作排空的支援方式。

本輪不申請新增DB/Worker/API Key。若需要額外付費或權限，請先明確說明；目前不授權任何正式寫入。
