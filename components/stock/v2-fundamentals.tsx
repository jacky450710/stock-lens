const displaySource=(source:string)=>{const brands=source?.match(/TWSE|TPEx|MOPS|FinMind|Yahoo(?: Finance)?/g);return brands?.length?[...new Set(brands)].join(' / '):source||'來源尚未取得';};
const dateOnly=(value:unknown)=>typeof value==='string'?value.slice(0,10):null;
export function sourceStatus(dataset:any,label:string){if(!dataset?.value||dataset.status==='unavailable'||dataset.status==='building')return '暫無資料';if(dataset.stale||dataset.status==='stale')return '最近有效資料';return label==='月營收'?'最新公告月份':'最新';}
export function ValuationMetrics({valuation,legacy}:any){const values=[['pe','本益比','PER','倍'],['pb','股價淨值比','PBR','倍'],['yield','殖利率','dividend_yield','%']];return <>{values.map(([key,label,oldKey,unit])=>{const value=valuation?.[key]?.value??legacy?.[oldKey];return <div key={key}><span>{label}</span><b>{typeof value==='number'&&Number.isFinite(value)?`${value.toLocaleString('zh-TW',{maximumFractionDigits:2})} ${unit}`:`目前來源沒有可用${label}`}</b></div>})}</>;}
export function V2Fundamentals({data}:any){
 const ds=data?.datasets||{},v=data?.valuation;
 const valuationSource=[...new Set([v?.pe?.source,v?.pb?.source,v?.yield?.source].filter(Boolean))].join(' / ')||ds.valuation?.source;
 const rows=[
  {title:'行情',dataset:ds.rawPrice,date:data?.marketDate||ds.rawPrice?.dataDate,source:ds.rawPrice?.source},
  {title:'法人',dataset:ds.institutional,date:data?.institutionalDate||ds.institutional?.dataDate,source:ds.institutional?.source},
  {title:'估值',dataset:ds.valuation,date:data?.valuationDate||ds.valuation?.dataDate,source:valuationSource},
  {title:'月營收',dataset:ds.revenue,date:data?.revenueMonth||ds.revenue?.dataDate,source:ds.revenue?.source},
  {title:'公司資料',dataset:ds.companyProfile,date:ds.companyProfile?.dataDate||dateOnly(data?.companyProfileUpdatedAt),source:ds.companyProfile?.source}
 ];
 return <section className="panel" aria-label="資料日期與來源"><div className="panel-head"><h2>資料日期與來源</h2></div><div className="data-source-grid">{rows.map(r=>{const status=sourceStatus(r.dataset,r.title);return <article className="data-source-card" key={r.title}><div className="data-source-heading"><h3>{r.title}</h3><span className={`source-badge ${status==='最新'||status==='最新公告月份'?'source-ready':status==='最近有效資料'?'source-stale':'source-empty'}`}>{status}</span></div><time className="data-source-date">{r.date||'尚無資料日期'}</time><p className="data-source-name">{displaySource(r.source)}</p>{r.title==='法人'&&data?.institutionalHistoryDays>0&&<small>已保存 {data.institutionalHistoryDays} 個交易日</small>}{r.title==='月營收'&&data?.revenue?.length>0&&<small>已保存 {data.revenue.length} 個月</small>}</article>})}</div>{data?.revenueTrends&&<details className="source-revenue-trends"><summary>月營收趨勢</summary>{[['threeMonth','3 個月'],['sixMonth','6 個月']].map(([key,label])=><p key={key}>{label}：{data.revenueTrends[key]?.map((r:any)=>`${r.month} ${(r.revenue/1e8).toLocaleString('zh-TW',{maximumFractionDigits:2})} 億`).join('；')||'資料不足'}</p>)}</details>}</section>;
}
