import {useState} from 'react';
import {financialComparisonLabel,financialPeriodLabel,fiscalQuarter,type FinancialReport,type RateKey} from '@/lib/financial-report';

const rateCards:[RateKey,string][]=[['gross','毛利率'],['operating','營業利益率'],['net','稅後淨利率']];
const format=(n:number,decimals=2)=>n.toLocaleString('zh-TW',{maximumFractionDigits:decimals});
const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
const value=(n:unknown,suffix='')=>finite(n)?format(n)+suffix:'—';
const tone=(n:unknown)=>!finite(n)||n===0?'':n>0?'red':'green';

const signed=(n:number,suffix:string)=>`${n>0?'+':''}${format(n)}${suffix}`;
function epsGrowth(current:number|null,previous:number|null){
 if(!finite(current)||!finite(previous))return null;
 const difference=current-previous;
 return {difference,text:previous>0?signed(difference/previous*100,'%'):signed(difference,' 元')};
}
export function FinancialReportPanel({report,loading}:{report:FinancialReport|null;loading:boolean}){
 const [epsMode,setEpsMode]=useState<'quarter'|'cumulative'>('quarter');
 if(!report||!Number.isInteger(report.period))return <section className="fund-card"><div className="fund-heading"><h2>財報獲利與 EPS</h2></div>
  <p className="fund-footnote">{loading?'正在讀取季報…':'目前尚無可核對的財報數據。'}</p></section>;
 const period=financialPeriodLabel(report.period),basis=report.basis==='quarter'?'單季':'累計';
 const eps=report.cumulativeEps??report.quarterEps;
 const history=Array.isArray(report.epsHistory)?report.epsHistory.filter(row=>row&&Number.isInteger(row.period)):[];
 const visibleHistory=history.filter(row=>row.period<=report.period&&row.period>report.period-8);
 const byPeriod=new Map(history.map(row=>[row.period,row]));
 const rates=Array.isArray(report.rateHistory)?report.rateHistory.filter(row=>row&&Number.isInteger(row.period)):[];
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
    {finite(eps)&&<span>{finite(report.cumulativeEps)?(byPeriod.get(report.period)?.cumulativeBasis==='summed'?'本年度累計（單季加總）':'本年度累計'):'單季'}</span>}
    {finite(report.cumulativeEps)&&finite(report.quarterEps)&&<span className={tone(report.quarterEps)}>單季 {value(report.quarterEps,' 元')}</span>}
   </article>
  </div>
  {auxiliary.some(([,n])=>finite(n))&&<dl className="fund-financial-aux">
   {auxiliary.filter(([,n])=>finite(n)).map(([label,n,suffix])=><div key={label}><dt>{label}</dt><dd>{value(n,suffix)}</dd></div>)}
  </dl>}
  {rates.length>0&&<table className="fund-revenue-table fund-eps-table fund-trend-table"><caption>近 8 季三率趨勢 · 單季</caption>
   <thead><tr><th scope="col">季別</th><th scope="col">毛利率</th><th scope="col">營益率</th><th scope="col">淨利率</th></tr></thead>
   <tbody>{rates.map(row=><tr key={row.period} data-latest={row.period===report.period}>
    <th scope="row">{financialPeriodLabel(row.period)}</th>
    {rateCards.map(([key])=>{
     const change=row.changes?.[key];
     return <td key={key} className={tone(change)}>{value(row.rates?.[key],'%')}
      {finite(change)&&<small>{signed(change,' pp')}</small>}
     </td>;
    })}
   </tr>)}</tbody>
  </table>}
  {visibleHistory.length>0&&<div className="fund-eps-history">
   <div className="fund-heading"><h3>近 8 季 EPS 趨勢</h3>
    <div className="fund-eps-mode" role="group" aria-label="EPS 計算口徑">
     <button type="button" aria-pressed={epsMode==='quarter'} onClick={()=>setEpsMode('quarter')}>單季</button>
     <button type="button" aria-pressed={epsMode==='cumulative'} onClick={()=>setEpsMode('cumulative')}>累計</button>
    </div>
   </div>
   <table className="fund-revenue-table fund-eps-table">
    <thead><tr><th scope="col">季別</th><th scope="col">{epsMode==='quarter'?'單季 EPS':'年度累計 EPS'}</th>
     {epsMode==='quarter'&&<th scope="col">季增</th>}<th scope="col">年增</th></tr></thead>
    <tbody>{visibleHistory.map(row=>{
     const eps=row[epsMode],qoq=epsMode==='quarter'?epsGrowth(eps,byPeriod.get(row.period-1)?.quarter??null):null;
     const yoy=epsGrowth(eps,byPeriod.get(row.period-4)?.[epsMode]??null);
     const quarter=fiscalQuarter(row.period);
     return <tr key={row.period} data-latest={row.period===report.period}><th scope="row">{financialPeriodLabel(row.period)}
      {epsMode==='cumulative'&&<small>{quarter===4?'全年':quarter===1?'Q1':'Q1～Q'+quarter}</small>}
      </th><td className={tone(eps)}>{value(eps,' 元')}
       {epsMode==='cumulative'&&row.cumulativeBasis==='summed'&&<small>單季加總</small>}
      </td>{epsMode==='quarter'&&<td className={tone(qoq?.difference)}>{qoq?.text??'—'}</td>}
      <td className={tone(yoy?.difference)}>{yoy?.text??'—'}</td>
     </tr>;
    })}</tbody>
   </table>
   <p className="fund-footnote">比較期 EPS 為零或負值時，顯示差額（元）。</p>
  </div>}
  <div className="fund-source-line"><a href={report.source} target="_blank" rel="noreferrer">財報來源 ↗</a>
   {finite(report.cumulativeEps)&&history.some(row=>finite(row.quarter)&&finite(row.cumulative)&&row.period%4!==0)&&<span>單季 EPS 由累計差額換算</span>}
  </div>
 </section>;
}
