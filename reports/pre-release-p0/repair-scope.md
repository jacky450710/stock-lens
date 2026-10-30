# 本輪最小修復範圍與重現證據

1. Source mergeInstitutionalDays原先只依日期合併。兩檔不同股票同日完全相同股數，或同股不同市場，可在沒有數字衝突時被合併。本輪先加失敗測試，再以整個序列的明示stock id/symbol與canonical market拒絕不一致；不編造缺少的id或放寬完整性。
2. Source/Locked institutionalPeriods原先只用YYYY-MM-DD regex，給定2026-02-31及calendarVerified=true會形成完整1日期間與914。本輪加股票身分衝突拒絕，並沿用既有validDate核對真實日期與anchor；無效序列不能給complete totals/model。四項邊界在修復前4FAIL、之後4PASS。沒有降低任何來源/日期驗證。
3. Source officialInstitutionalPage整日isolate/edge cache被另一股票重用時，sourceChecks仍給200，容易被誤認成新官方HTTP。本輪用留存真實T86同日2330→1802→1303證明只有一次上游取數，cache檢查卻曾200；修後only official-http給200，isolate/edge/null；股票進度cache原本也是null，保持一致。新測試先FAIL後PASS。
4. Locked原安全錯誤碼呈現FAIL為真實產品缺陷；Source/Locked同步修stock-client-cache與共用typed client-api-error。保留原message、穩定ASCII code與status/upstream metadata；不可信code不追加、拒絕回應不進成功cache。沒有會員/額度/Writer改動。
5. Locked兩個舊安全檔setup錯誤改用真實現行Gateway/PG隔離契約，未刪測試主題、未恢復本機D1會員。完整修復證據見locked-fail-repair.md。

未修改：TWSE/T86持久化Writer、checkpoint/lease/publication核心、TPEx URL/Headers正式預設、會員/HMAC/Gateway SQL、DB schema/hosting/正式設定、K棒手勢/還原係數/圖表UI。

本輪不需要新增migration或key。回退程式修復可revert本輪提交，但這不構成正式DB rollback方案。CacheAPI仍是6h歷史/15min anchor的best effort，不保證跨區/換anchor/eviction/並行isolate永久累積，且正式Writer仍關閉。914仍明示daily-net-shares替代口徑，不冒充實際gross買賣量。
