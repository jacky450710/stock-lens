'use client';
const names:Record<string,string>={'price:TWSE':'TWSE 行情','price:TPEx':'TPEx 行情','institutional:TWSE':'TWSE T86','institutional:TPEx':'TPEx 法人',etf:'ETF 持股','derived:market':'衍生資料',replication:'Locked 增量同步'};
const reasons:Record<string,string>={BACKUP_NOT_VERIFIED:'尚未確認正式資料庫備份；寫入維持停用。',BACKUP_ACCEPTANCE_ALREADY_USED:'本次備份已使用過驗收，不會再次執行。',PREVIOUS_SMOKE_REQUIRES_REVIEW:'前次驗收尚未確認完成，需先人工檢查。',RESOURCE_LIMIT_REQUIRES_REVIEW:'曾發生資源超限，禁止自動重試。',UPDATE_JOB_REQUIRES_REVIEW:'更新工作正在執行或需要檢查，暫停驗收。',RESOURCE_EXCEEDED:'偵測到資源超限／1102，已停止且不會自動重試。',SOURCE_TIMEOUT:'來源連線逾時；保留原資料。',DIAGNOSTIC_SOURCE_CONFIGURATION_MISSING:'來源連線設定尚未確認。',SYNC_RESPONSE_SIGNATURE_INVALID:'未取得可信來源簽章，僅顯示本地診斷。',RESPONSE_NOT_VERIFIED:'未取得可驗證回覆，請先唯讀檢查。'};
const describe=(code:string)=>reasons[code]||code;
const outcome=(value:any)=>value===true?'成功':value===false?'失敗':'尚未驗證';
const time=(value:any)=>value?new Date(value).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false}):'尚未取得';
export function WriterDiagnosticsView({data,result,busy,attempted,notice,onRead,onRun,onCopy}:any){
 const proof=result?.result||data?.lastRun,canRun=data?.safety?.ready===true&&!busy&&!attempted;
 const allReasons=[...new Set<string>([...(data?.safety?.reasons||[]),...(result?.reasons||[])])];
 return <section className="member-card writer-diagnostics" aria-labelledby="writer-diagnostics-title" aria-busy={busy}>
  <div className="writer-diagnostic-heading"><div><span className="writer-diagnostic-eyebrow">JACKY ADMIN</span><h2 id="writer-diagnostics-title">資料更新診斷</h2></div><span className="writer-diagnostic-badge">排程維持暫停</span></div>
  <p>只驗收 5 筆已驗證真實資料。不發布行情、不補全市場、不執行同步。</p>
  <dl className="writer-diagnostic-metrics">
   <div><dt>Source Writer 版本</dt><dd>{data?.source?.writerRelease||'來源尚未驗證'}</dd></div><div><dt>Locked 已部署版本</dt><dd>{data?.destination?.writerRelease||'讀取中'}</dd></div>
   <div><dt>目標 Site</dt><dd className="writer-diagnostic-id">{data?.source?.siteId||'待來源簽章確認'}</dd></div><div><dt>目標 D1</dt><dd>Premium Source／{data?.source?.binding||'待確認'} <small>伺服器綁定，非會員資料庫</small></dd></div>
   <div><dt>測試批次數量</dt><dd>5 筆 <small>獨立暫存、完成後清理</small></dd></div><div><dt>備份與回滾</dt><dd>{data?.safety?.backupConfirmed?'備份已確認':'備份未確認'}<small>只清理未發布測試資料</small></dd></div>
  </dl>
  <div className="writer-diagnostic-actions"><button type="button" onClick={onRead} disabled={busy}>唯讀重新檢查</button><button type="button" className="writer-smoke-button" onClick={onRun} disabled={!canRun}>安全驗收 5 筆</button></div>
  {!data&&!busy&&<p role="status">尚未取得診斷，請重新檢查。</p>}
  {allReasons.length>0&&<div className="writer-diagnostic-warning" role="status"><b>正式寫入未啟用</b><ul>{allReasons.map(code=><li key={code}>{describe(code)}</li>)}</ul></div>}
  {notice&&<p role="status" aria-live="polite">{notice}</p>}
  <details><summary>各資料集可信日期與 checkpoint</summary>
   {(data?.datasets||[]).map((s:any)=><article className="writer-diagnostic-dataset" key={s.dataset}><h3>{names[s.dataset]||s.dataset}</h3><dl><div><dt>可信日期</dt><dd>{s.effectiveTradeDate||'尚待確認'}</dd></div><div><dt>狀態／階段</dt><dd>{s.status}／{s.stage||'—'}</dd></div><div><dt>Checkpoint</dt><dd>{s.cursor||s.batchId||'—'}</dd></div>{s.lastError&&<div><dt>最近失敗</dt><dd>{describe(s.lastError)}</dd></div>}</dl></article>)}
   {!data?.datasets?.length&&<p>來源未連線時不以 Locked 日期冒充 Source 日期。</p>}
   <h3>Premium Locked 本地狀態</h3>{data?.destination?.datasets?.map((s:any)=><p key={s.dataset}>{names[s.dataset]||s.dataset}：{s.effectiveTradeDate||'尚待確認'} · {s.status}</p>)}
  </details>
  <details open={!!result}><summary>本次驗收結果</summary><dl className="writer-diagnostic-metrics">
   <div><dt>工作狀態</dt><dd>{result?.status||proof?.status||'尚未執行'}</dd></div><div><dt>D1 readback</dt><dd>{outcome(proof?.readback)}</dd></div><div><dt>驗收 checkpoint</dt><dd>{proof?.stage||'尚未建立'}</dd></div><div><dt>工作識別</dt><dd className="writer-diagnostic-id">{proof?.operationId||result?.operationId||'尚未建立'}</dd></div><div><dt>Checkpoint 保存</dt><dd>{outcome(proof?.checkpointSaved)}</dd></div><div><dt>重複寫入保護</dt><dd>{outcome(proof?.idempotent)}</dd></div><div><dt>測試資料清理</dt><dd>{outcome(proof?.rollbackVerified)}</dd></div><div><dt>可信快照保持不變</dt><dd>{outcome(proof?.trustedSnapshotUnchanged)}</dd></div>
   <div><dt>執行時間</dt><dd>{time(proof?.startedAt)}</dd></div><div><dt>驗收操作耗時</dt><dd>{Number.isFinite(proof?.operationWallTimeMs)?`${proof.operationWallTimeMs.toFixed(1)} ms`:'尚未量測'}</dd></div><div><dt>Worker CPU／Wall／Memory</dt><dd>平台未提供<small>操作耗時不代表平台 CPU 或 Invocation Wall</small></dd></div><div><dt>Cloudflare 1102</dt><dd>{proof?.resourceLimit==='detected'||result?.status==='resource_exceeded'?'已偵測，停止重試':proof?.resourceLimit==='not_observed_in_this_request'?'本次請求未觀察到':'尚未驗證'}</dd></div>
  </dl>{proof?.reason&&<p>{describe(proof.reason)}</p>}<p>5 筆測試成功也不代表可信資料發布、Locked 增量同步或每日排程已通過驗收。</p></details>
  <p className="writer-diagnostic-schedule">排程政策：保持暫停。平台即時啟用狀態未由此工具查詢，本頁沒有啟用排程按鈕。</p>
  <button type="button" onClick={onCopy} disabled={!data&&!result}>複製驗收結果</button>
  <details><summary>可複製的驗收結果</summary><textarea aria-label="可複製的驗收結果" readOnly value={JSON.stringify({diagnostics:data,result},null,2)}/></details>
 </section>;
}
