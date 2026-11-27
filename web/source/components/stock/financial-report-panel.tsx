import {useState} from 'react';
import {cashFlowPeriodLabel,cashFountainName,cashFountainDescription,type CashFlowSummary,threeRatesStrategyName,threeRatesStrategyDescription,financialComparisonLabel,financialPeriodLabel,fiscalQuarter,fiscalYear,type FinancialReport,type RateKey} from '@/lib/financial-report';

const rateCards:[RateKey,string][]=[['gross','毛利率'],['operating','營業利益率'],['net','稅後淨利率']];
const format=(n:number,decimals=2)=>n.toLocaleString('zh-TW',{maximumFractionDigits:decimals});
const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
const value=(n:unknown,suffix='')=>finite(n)?format(n)+suffix:'—';
const tone=(n:unknown)=>!finite(n)||n===0?'':n>0?'red':'green';

export function FinancialReportPanel({report,loading}:{report:FinancialReport|null;loading:boolean}){
 const [mode,setMode]=useState<'quarter'|'cumulative'>('quarter');
 if(!report||!Number.isInteger(report.period))return <section className="fund-card"><div className="fund-heading"><h2>財報獲利與 EPS</h2></div>
  <p className="fund-footnote">{loading?'正在讀取季報…':'目前尚無可核對的財報數據。'}</p></section>;
 const period=financialPeriodLabel(report.period),basis=report.basis==='quarter'?'單季':'累計';
 const eps=report.cumulativeEps??report.quarterEps;
 const epsByPeriod=new Map((Array.isArray(report.epsHistory)?report.epsHistory:[]).map(row=>[row.period,row]));
 const ratesByPeriod=new Map((Array.isArray(report.rateHistory)?report.rateHistory:[]).map(row=>[row.period,row]));
 const periods=[...new Set([report.period,...epsByPeriod.keys(),...ratesByPeriod.keys()])]
  .filter(p=>Number.isInteger(p)&&p<=report.period&&p>report.period-12).sort((a,b)=>b-a);
 const latest=ratesByPeriod.get(report.period);
 const pretax=report.basis==='quarter'?latest?.pretax:latest?.cumulativePretax;
 const auxiliary:[string,number|null|undefined,string][]=[
  ['稅前淨利率',pretax,'%'],['稅後淨利（'+basis+'）',finite(report.net)?report.net/1e8:null,' 億元'],
  ['每股淨值',report.bps,' 元'],['股東權益報酬率（'+basis+'）',report.roe,'%'],['負債比',report.debtRatio,'%']
 ];
 return <section className="fund-card fund-financial">
  <div className="fund-heading"><h2>財報獲利與 EPS</h2><div className="fund-financial-labels">
   <span>{period} · {basis}</span>{report.threeRatesUp&&<strong className="three-rates-badge" title={threeRatesStrategyDescription}>{threeRatesStrategyName}</strong>}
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
    {finite(eps)&&<span>{finite(report.cumulativeEps)?(epsByPeriod.get(report.period)?.cumulativeBasis==='summed'?'本年度累計（單季加總）':'本年度累計'):'單季'}</span>}
    {finite(report.cumulativeEps)&&finite(report.quarterEps)&&<span className={tone(report.quarterEps)}>單季 {value(report.quarterEps,' 元')}</span>}
   </article>
  </div>
  {auxiliary.some(([,n])=>finite(n))&&<dl className="fund-financial-aux">
   {auxiliary.filter(([,n])=>finite(n)).map(([label,n,suffix])=><div key={label}><dt>{label}</dt><dd className={tone(n)}>{value(n,suffix)}</dd></div>)}
  </dl>}
  <div className="fund-profit-history">
   <div className="fund-heading"><h3>獲利趨勢</h3>
    <div className="fund-eps-mode" role="group" aria-label="歷史財報計算口徑">
     <button type="button" aria-pressed={mode==='quarter'} onClick={()=>setMode('quarter')}>單季</button>
     <button type="button" aria-pressed={mode==='cumulative'} onClick={()=>setMode('cumulative')}>累計</button>
    </div>
   </div>
   <div className="fund-profit-scroll" tabIndex={0} role="region" aria-label="逐季財報獲利與 EPS">
    <table className="fund-profit-table">
     <thead><tr>{['季別','毛利率','營益率','稅前淨利率','稅後淨利率','EPS (元)'].map(title=><th scope="col" key={title}>{title}</th>)}</tr></thead>
     <tbody>{periods.map(p=>{
      const r=ratesByPeriod.get(p),e=epsByPeriod.get(p),cumulative=mode==='cumulative';
      const rates=(cumulative?r?.cumulativeRates:r?.rates)??(p===report.period&&mode===report.basis?report.rates:null);
      const values=[rates?.gross,rates?.operating,cumulative?r?.cumulativePretax:r?.pretax,rates?.net,e?.[mode]??(p===report.period?(cumulative?report.cumulativeEps:report.quarterEps):null)];
      return <tr key={p} data-latest={p===report.period}>
       <th scope="row" title={financialPeriodLabel(p)}>{String(fiscalYear(p)).slice(-2)}Q{fiscalQuarter(p)}</th>
       {values.map((n,i)=><td key={i} className={tone(n)}>{value(n,i<4?'%':'')}</td>)}
      </tr>;
     })}</tbody>
    </table>
   </div>
  </div>
  <div className="fund-source-line"><a href={report.source} target="_blank" rel="noreferrer">財報來源 ↗</a></div>
 </section>;
}

export function CashFlowPanel({cashFlow}:{cashFlow:CashFlowSummary|null}){
 if(!cashFlow?.history.length)return null;
 const rows=[...cashFlow.history].reverse();
 return <section className="fund-card fund-financial">
  <div className="fund-heading">
   <h2>每股自由現金流（元）</h2>
   {cashFlow.cashFountain&&<strong className="cash-fountain-badge" title={cashFountainDescription}>{cashFountainName}</strong>}
  </div>
  <div className="fund-profit-scroll" tabIndex={0} role="region" aria-label="年度與近四季現金流">
   <table className="fund-profit-table">
    <thead><tr><th scope="col">年度／期別</th><th scope="col">每股自由現金流<br/>（元）</th>
     <th scope="col">營業現金流<br/>（億）</th><th scope="col">投資現金流<br/>（億）</th></tr></thead>
    <tbody>{rows.map((row,index)=><tr key={row.period} data-latest={index===0}>
     <th scope="row">{cashFlowPeriodLabel(row.period)}</th>
     {[row.perShare,row.operatingThousands/100_000,row.investingThousands/100_000].map((n,i)=><td key={i} className={tone(n)}>{value(n)}</td>)}
    </tr>)}</tbody>
   </table>
  </div>
 </section>;
}
