import {useEffect,useState} from 'react';
import {loadRevenueHistory} from '@/lib/revenue-history-client';
import {isRequestAbort} from '@/lib/request-timeout';
import {PeerPeReference} from './peer-pe-reference';
import {ValuationMetrics} from './v2-fundamentals';

type RevenueRow={month:string;revenue:number|null;mom:number|null;yoy:number|null;
 cumRevenue:number|null;cumYoy:number|null;priorYearRevenue:number|null};
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const monthIndex=(month:string)=>Number(month.slice(0,4))*12+Number(month.slice(5,7))-1;
const monthLabel=(month:string)=>month.replace('-','/');
const amount=(value:number|null)=>value===null?'—':`${(value/1e8).toLocaleString('zh-TW',{minimumFractionDigits:2,maximumFractionDigits:2})} 億`;
export function revenueDisplayRows(data:any):RevenueRow[]{
 const input=[...(data?.revenueTrends?.sixMonth||[]),...(data?.revenueTrends?.threeMonth||[]),...(data?.revenue||[]),...(data?.revenueHistory||[])];
 const rows=new Map<string,RevenueRow>();
 for(const row of input){
  const month=row.yearMonth||row.month||`${row.revenue_year}-${String(row.revenue_month).padStart(2,'0')}`;
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))continue;
  const previous=rows.get(month),revenue=finite(row.revenue)&&row.revenue>=0?row.revenue:null;
  const sameAmount=previous?.revenue===revenue||revenue===null;
  const keep=(value:unknown,retained:number|null|undefined)=>finite(value)?value:sameAmount?retained??null:null;
  const comparable=(amount:unknown,reported:unknown,normalized:unknown)=>{
   if(row.verified!==true)return null;
   if(revenue!==null&&finite(amount)&&amount>0)return (revenue/amount-1)*100;
   return finite(reported)?reported:finite(normalized)?normalized:null;
  };
  rows.set(month,{month,revenue:revenue??previous?.revenue??null,
   mom:keep(comparable(row.priorMonthRevenue,row.reportedMom,row.mom),previous?.mom),
   yoy:keep(comparable(row.priorYearRevenue,row.reportedYoy,row.yoy),previous?.yoy),
   cumRevenue:keep(row.cumRevenue??row.cumulativeRevenue,previous?.cumRevenue),cumYoy:keep(row.cumYoy??row.cumulativeYoy,previous?.cumYoy),
   priorYearRevenue:keep(row.priorYearRevenue,previous?.priorYearRevenue)});
 }
 const sorted=[...rows.values()].sort((a,b)=>a.month.localeCompare(b.month));
 return sorted.map((row,i)=>{const prev=sorted[i-1],prior=rows.get(`${Number(row.month.slice(0,4))-1}-${row.month.slice(5)}`);return {...row,mom:(row.revenue!==null&&prev?.revenue!==null&&prev?.revenue>0&&monthIndex(row.month)-monthIndex(prev.month)===1?(row.revenue/prev.revenue-1)*100:row.mom),yoy:row.revenue!==null&&prior&&prior.revenue!==null&&prior.revenue>0?(row.revenue/prior.revenue-1)*100:row.yoy}});
}
export function revenueTrendSummary(rows:RevenueRow[]):string{
 const recent=rows.slice(-3);
 if(recent.length<3||recent.some(r=>r.revenue===null)||recent.some((r,i)=>i>0&&monthIndex(r.month)-monthIndex(recent[i-1].month)!==1))return '';
 const values=recent.map(r=>r.revenue!);
 if(values[1]>values[0]&&values[2]>values[1])return '近 3 月營收連續成長';
 if(values[1]<values[0]&&values[2]<values[1])return '近 3 月營收連續下降';
 if(values[2]<values[1]||values[2]<values[0])return '近 3 月營收趨勢轉弱';
 if(values.every(v=>v===values[0]))return '近 3 月營收持平';
 return '近 3 月營收高檔震盪';
}
function RevenueList({rows,label}: {rows:RevenueRow[];label:string}){
 return <section className="revenue-period" aria-label={label}><h4>{label}</h4>{rows.length?<table className="revenue-table"><thead><tr><th scope="col">月份</th><th scope="col">營收</th><th scope="col">MoM</th><th scope="col">YoY</th></tr></thead><tbody>{rows.map(row=><tr key={row.month}><th scope="row"><time dateTime={row.month}>{monthLabel(row.month)}</time></th><td>{amount(row.revenue)}</td><td className={row.mom!==null&&row.mom>0?'red':row.mom!==null&&row.mom<0?'green':'revenue-neutral'}>{row.mom===null?'—':`${row.mom>0?'▲':row.mom<0?'▼':''}${Math.abs(row.mom).toFixed(1)}%`}</td><td className={row.yoy!==null&&row.yoy>0?'red':row.yoy!==null&&row.yoy<0?'green':'revenue-neutral'}>{row.yoy===null?'—':`${row.yoy>0?'▲':row.yoy<0?'▼':''}${Math.abs(row.yoy).toFixed(1)}%`}</td></tr>)}</tbody></table>:<p className="revenue-empty">暫無月營收資料</p>}</section>;
}
export function RevenueHistoryCompletion({symbol}:{symbol:string}){
 const [progress,setProgress]=useState(''),[failure,setFailure]=useState('');
 useEffect(()=>{if(!symbol)return;const controller=new AbortController();setProgress('官方歷史營收讀取中…');setFailure('');void loadRevenueHistory(symbol,controller.signal,state=>{if(controller.signal.aborted)return;setProgress(`已取得 ${state.rows.length}／24 個月 · ${state.anchor}`);window.dispatchEvent(new CustomEvent('stock-lens-revenue-data',{detail:state}));}).then(state=>{if(!controller.signal.aborted&&state&&!state.complete)setFailure(state.errors.map((e:any)=>e.month+': '+e.errorCode).join('；'));}).catch(e=>{if(!controller.signal.aborted&&!isRequestAbort(e))setFailure(e instanceof Error?e.message:'REVENUE_HISTORY_UNAVAILABLE');});return()=>controller.abort();},[symbol]);
 return <div aria-live="polite"><small>{progress}</small>{failure&&<details><summary>營收尚缺月份／來源原因</summary><p>{failure}</p></details>}</div>;
}
export function ValuationRevenue({data,peerPe}:any){
 const rows=revenueDisplayRows(data),latest=rows.at(-1),valuationDate=data?.valuationDate||data?.datasets?.valuation?.dataDate||data?.valuation?.pb?.dataDate||data?.valuation?.pe?.dataDate;
 return <section className="panel" aria-label="估值與營收"><div className="panel-head"><h2>估值與營收</h2></div><div className="rows valuation-revenue-metrics"><ValuationMetrics valuation={data?.valuation} legacy={data?.per}/><PeerPeReference comparison={peerPe}/><div><span>月營收</span><div className="latest-monthly-revenue"><b>{latest?amount(latest.revenue):'—'}</b>{latest&&<time dateTime={latest.month}>{monthLabel(latest.month)}</time>}</div></div></div>{valuationDate&&<p className="dataset-date">估值資料日 {valuationDate}</p>}<div className="revenue-trends"><h3>月營收趨勢</h3><RevenueHistoryCompletion symbol={data?.id}/><RevenueList rows={rows.slice(-3)} label="最近 3 個月"/><RevenueList rows={rows.slice(-6)} label="最近 6 個月"/><details><summary>最近 24 個月（已取得 {rows.length} 個月）</summary><RevenueList rows={rows.slice(-24)} label="最近 24 個月"/></details><p className="revenue-trend-summary">{revenueTrendSummary(rows)||`目前取得 ${rows.length} 個月資料`}</p></div></section>;
}
