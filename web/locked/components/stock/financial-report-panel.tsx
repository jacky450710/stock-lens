import {financialComparisonLabel,financialPeriodLabel,type FinancialReport,type RateKey} from '@/lib/financial-report';

const rateCards:[RateKey,string][]=[['gross','毛利率'],['operating','營業利益率'],['net','稅後淨利率']];
const format=(n:number,decimals=2)=>n.toLocaleString('zh-TW',{maximumFractionDigits:decimals});
const value=(n:number|null,suffix='')=>n===null?'—':format(n)+suffix;
const tone=(n:number|null)=>n===null||n===0?'':n>0?'red':'green';

export function FinancialReportPanel({report,loading}:{report:FinancialReport|null;loading:boolean}){
 if(!report)return <section className="fund-card"><div className="fund-heading"><h2>財報獲利與 EPS</h2></div>
  <p className="fund-footnote">{loading?'正在讀取季報…':'目前尚無可核對的財報數據。'}</p></section>;
 const period=financialPeriodLabel(report.period),basis=report.basis==='quarter'?'單季':'累計';
 const eps=report.cumulativeEps??report.quarterEps;
 const auxiliary:[string,number|null,string][]=[
  ['稅後淨利（'+basis+'）',report.net===null?null:report.net/1e8,' 億元'],
  ['每股淨值',report.bps,' 元'],['股東權益報酬率（'+basis+'）',report.roe,'%'],['負債比',report.debtRatio,'%']
 ];
 return <section className="fund-card fund-financial">
  <div className="fund-heading"><h2>財報獲利與 EPS</h2><div className="fund-financial-labels">
   <span>{period} · {basis}</span>{report.threeRatesUp&&<strong className="three-rates-badge">🔥 三率三升</strong>}
  </div></div>
  {report.comparisonPeriod!==null&&<p className="fund-financial-comparison">{financialComparisonLabel(report)}（{financialPeriodLabel(report.comparisonPeriod)} · {basis}）</p>}
  <div className="fund-kpis">
   {rateCards.map(([key,title])=>{
    const change=report.changes?.[key]??null;
    return <article className="fund-kpi" key={key}><h3>{title}</h3><strong className={tone(report.rates[key])}>{value(report.rates[key],'%')}</strong>
     {change!==null&&<span className={tone(change)}>{change>0?'+':''}{format(change,3)} 個百分點</span>}
    </article>;
   })}
   <article className="fund-kpi"><h3>最新 EPS</h3><strong className={tone(eps)}>{value(eps,' 元')}</strong>
    {eps!==null&&<span>{report.cumulativeEps!==null?'本年度累計':'單季'}</span>}
    {report.cumulativeEps!==null&&report.quarterEps!==null&&<span className={tone(report.quarterEps)}>單季 {value(report.quarterEps,' 元')}</span>}
   </article>
  </div>
  {auxiliary.some(([,n])=>n!==null)&&<dl className="fund-financial-aux">
   {auxiliary.filter(([,n])=>n!==null).map(([label,n,suffix])=><div key={label}><dt>{label}</dt><dd>{value(n,suffix)}</dd></div>)}
  </dl>}
  {report.epsHistory.length>0&&<table className="fund-revenue-table fund-eps-table"><caption>近四季 EPS（元）</caption>
   <thead><tr><th scope="col">財報期別</th><th scope="col">單季 EPS</th><th scope="col">年度累計 EPS</th></tr></thead>
   <tbody>{report.epsHistory.map(row=><tr key={row.period}><th scope="row">{financialPeriodLabel(row.period)}</th>
    <td className={tone(row.quarter)}>{value(row.quarter)}</td><td className={tone(row.cumulative)}>{value(row.cumulative)}</td>
   </tr>)}</tbody>
  </table>}
  <div className="fund-source-line"><a href={report.source} target="_blank" rel="noreferrer">財報來源 ↗</a>
   {report.cumulativeEps!==null&&report.epsHistory.some(row=>row.quarter!==null&&row.cumulative!==null&&row.period%4!==0)&&<span>單季 EPS 由累計差額換算</span>}
  </div>
 </section>;
}
