import {financialPeriodLabel} from '@/lib/financial-report';
import {stockProfitForecast} from '@/lib/stock-profit-forecast';

const number=new Intl.NumberFormat('zh-TW',{maximumFractionDigits:2,minimumFractionDigits:2});
const fmt=(value:number)=>number.format(value);
const range=(value:{low:number;high:number})=>`${fmt(value.low)}～${fmt(value.high)} 元`;

export function StockProfitForecast(props:Parameters<typeof stockProfitForecast>[0]){
 const {recent,estimate}=stockProfitForecast(props);
 return <section className="fund-card fund-forecast" aria-labelledby="fund-forecast-title">
  <div className="fund-heading"><h2 id="fund-forecast-title">未來獲利預估</h2>{estimate&&<span>{financialPeriodLabel(estimate.period)} · 情境試算</span>}</div>
  {estimate?<>
   <dl className="fund-forecast-metrics">
    <div><dt>下一季 EPS</dt><dd>{range(estimate.quarter)}</dd><small>中值 {fmt(estimate.quarter.mid)} 元</small></div>
    {estimate.fullYear&&<div><dt>{estimate.year} 全年 EPS</dt><dd>{range(estimate.fullYear)}</dd><small>中值 {fmt(estimate.fullYear.mid)} 元</small></div>}
    {estimate.pe!==null&&<div><dt>預估本益比</dt><dd>{fmt(estimate.pe)} 倍</dd><small>最新收盤 ÷ 全年 EPS 中值</small></div>}
   </dl>
   {!estimate.fullYear&&<p className="fund-footnote">虧損或資料不足，暫不適用本益比預估</p>}
   <p className="fund-footnote">預估季已公布 {estimate.quarterRevenue.reported} 個月，
    {estimate.quarterRevenue.estimated.length>0?`其餘 ${estimate.quarterRevenue.estimated.join('、')} 以近三筆公布月營收均值 ${fmt(estimate.average!/1e8)} 億估算。`:'採已公布月營收。'}
    {' '}近四季單季淨利率低／中／高為 {fmt(estimate.margins.low)}%／{fmt(estimate.margins.mid)}%／{fmt(estimate.margins.high)}%。
    {estimate.fullYear&&` 全年 EPS 為累計已公布 ${fmt(estimate.ytd!)} 元加上剩餘 ${estimate.projectedQuarters} 季預估。`}
   </p>
  </>:<p className="fund-footnote">虧損或資料不足，暫不適用本益比預估</p>}
  {recent.length>0&&<table className="fund-revenue-table fund-forecast-table">
   <caption>近 6 個月營收</caption>
   <thead><tr><th scope="col">月份</th><th scope="col">營收（億）</th><th scope="col">YoY</th></tr></thead>
   <tbody>{[...recent].reverse().map(row=><tr key={row.month}><th scope="row">{row.month.replace('-','/')}</th>
    <td>{row.revenue===null?'—':fmt(row.revenue/1e8)}</td>
    <td className={row.yoy===null||row.yoy===0?'':row.yoy>0?'red':'green'}>{row.yoy===null?'—':`${row.yoy>0?'+':''}${fmt(row.yoy)}%`}</td>
   </tr>)}</tbody>
  </table>}
 </section>;
}
