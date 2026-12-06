export function EtfSummary({chosen}:{chosen:any}){
 const fields=[['完整持股',`${chosen.currentCount??'—'} / ${chosen.expectedCount??'—'}`],['前次完整持股',chosen.previousCount==null?'尚待取得':`${chosen.previousCount} 檔`],['本次資料日',chosen.dataDate||'尚待發布'],['前次資料日',chosen.previousDate||'尚待取得']];
 return <header className="etf-summary-card"><h3>{chosen.fund.etfCode} {chosen.fund.etfName}</h3><p className="etf-summary-type">{chosen.fund.kind==='active'?'主動式 ETF':'被動式 ETF'}<span className="etf-complete-badge">{chosen.completeness==='complete'?'完整':'最近有效資料'}</span></p><dl>{fields.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>{chosen.stale&&<p className="etf-meta">顯示最近一次完整持股；今日持股尚未發布或尚未取得。</p>}</header>;
}
