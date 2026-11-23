import {financialComparisonLabel,financialPeriodLabel,type FinancialReport,type RateKey} from '@/lib/financial-report';

const rateCards:[RateKey,string][]=[['gross','毛利率'],['operating','營業利益率'],['net','稅後淨利率']];
const format=(n:number,decimals=2)=>n.toLocaleString('zh-TW',{maximumFractionDigits:decimals});
const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
const value=(n:unknown,suffix='')=>finite(n)?format(n)+suffix:'—';
const tone=(n:unknown)=>!finite(n)||n===0?'':n>0?'red':'green';

export function FinancialReportPanel({report,loading}:{report:FinancialReport|null;loading:boolean}){
 if(!report||!Number.isInteger(report.period))return <section className="fund-card"><div className="fund-heading"><h2>財報獲利與 EPS</h2></div>
  <p className="fund-footnote">{loading?'正在讀取季報…':'目前尚無可核對的財報數據。'}</p></section>;
 const period=financialPeriodLabel(report.period),basis=report.basis==='quarter'?'單季':'累計';
 const eps=report.cumulativeEps??report.quarterEps;
 const history=Array.isArray(report.epsHistory)?report.epsHistory.filter(row=>row&&Number.isInteger(row.period)):[];
 const auxiliary:[string,number|null,string][]=[
  ['稅後淨利（'+basis+'）',finite(report.net)?report.net/1e8:null,' 億元'],
  ['每股淨值',report.bps,' 元'],['股東權益報酬率（'+basis+'）',report.roe,'%'],['負債比',report.debtRatio,'%']
 ];
 return <section className="fund-card fund-financial">
  <div className="fund-heading"><h2>財報獲利與 EPS</h2><div className="fund-financial-labels">
   <span>{period} · {basis}</span>{report.threeRatesUp&&<strong className="three-rates-badge">🔥 三率三升</strong>}
  </div></div>
  {finite(report.comparisonPeriod)&&<p className="fund-financial-comparison">{financialComparisonLabel(report)}（{financialPeriodLabel(report.comparisonPeriod)} · {basis}）</p>}
  <div className="fund-kpis">
   {rateCards.map(([key,title])=>{
    const change=report.changes?.[key]??null;
    return <article className="fund-kpi" key={key}><h3>{title}</h3><strong className={tone(report.rates?.[key])}>{value(report.rates?.[key],'%')}</strong>
     {finite(change)&&<span className={tone(change)}>{change>0?'+':''}{format(change,3)} 個百分點</span>}
    </article>;
   })}
   <article className="fund-kpi"><h3>最新 EPS</h3><strong className={tone(eps)}>{value(eps,' 元')}</strong>
    {finite(eps)&&<span>{finite(report.cumulativeEps)?'本年度累計':'單季'}</span>}
    {finite(report.cumulativeEps)&&finite(report.quarterEps)&&<span className={tone(report.quarterEps)}>單季 {value(report.quarterEps,' 元')}</span>}
   </article>
  </div>
  {auxiliary.some(([,n])=>finite(n))&&<dl className="fund-financial-aux">
   {auxiliary.filter(([,n])=>finite(n)).map(([label,n,suffix])=><div key={label}><dt>{label}</dt><dd>{value(n,suffix)}</dd></div>)}
  </dl>}
  {history.length>0&&<table className="fund-revenue-table fund-eps-table"><caption>近四季 EPS（元）</caption>
   <thead><tr><th scope="col">財報期別</th><th scope="col">單季 EPS</th><th scope="col">年度累計 EPS</th></tr></thead>
   <tbody>{history.map(row=><tr key={row.period}><th scope="row">{financialPeriodLabel(row.period)}</th>
    <td className={tone(row.quarter)}>{value(row.quarter)}</td><td className={tone(row.cumulative)}>{value(row.cumulative)}</td>
   </tr>)}</tbody>
  </table>}
  <div className="fund-source-line"><a href={report.source} target="_blank" rel="noreferrer">財報來源 ↗</a>
   {finite(report.cumulativeEps)&&history.some(row=>finite(row.quarter)&&finite(row.cumulative)&&row.period%4!==0)&&<span>單季 EPS 由累計差額換算</span>}
  </div>
 </section>;
}
