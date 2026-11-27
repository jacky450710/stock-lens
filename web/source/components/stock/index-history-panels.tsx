import {KDIndicator} from './kd-indicator';
import type {Bar} from '@/lib/analysis';
import type {ChartViewport} from '@/lib/chart-viewport';
import type {ChipDay} from '@/lib/index-tape';

const valid=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
const fmt=(n:unknown,d=2)=>valid(n)?n.toLocaleString('zh-TW',{minimumFractionDigits:d,maximumFractionDigits:d}):'—';
const sign=(n:unknown,d=2)=>valid(n)?(n>0?'+':'')+fmt(n,d):'—';
const colour=(n:unknown)=>valid(n)&&n!==0?n>0?'ix-up':'ix-down':'';
const gold='#edc47f',blue='#8bcaff',up='#fa8c78',down='#50d4ad';
type Value=number|null|undefined;
type Line={values:Value[];color:string};
function MiniPlot({label,lines=[],bars,domain,separate=false}:{label:string;lines?:Line[];bars?:Value[];domain?:[number,number];separate?:boolean}){
 const count=bars?.length??lines[0]?.values.length??0;
 const heights=lines.flatMap(line=>line.values.filter(valid));
 const range=(values:number[])=>{const low=Math.min(...values),high=Math.max(...values);return (v:number)=>high===low?42:78-(v-low)/(high-low)*70;};
 const values=domain??[...heights,...(bars&&!separate?[0,...bars.filter(valid)]:[])];
 const y=range(values),by=separate?range([0,...(bars?.filter(valid)??[])]):y;
 const x=(i:number)=>(i+.5)*400/count;
 if(!count||!heights.length&&!bars?.some(valid))return <small>本期未公布</small>;
 return <svg className="ix-plot" viewBox="0 0 400 84" preserveAspectRatio="none" role="img" aria-label={label}>
  {[12,42,74].map(v=><line key={v} x1="0" x2="400" y1={v} y2={v} stroke="#56677a" opacity=".22"/>)}
  {bars&&<><line x1="0" x2="400" y1={by(0)} y2={by(0)} stroke="#677789" opacity=".6"/>
  {bars.map((v,i)=>valid(v)&&v!==0?<rect key={i} x={x(i)-150/count} y={Math.min(by(0),by(v))} width={300/count} height={Math.max(.8,Math.abs(by(v)-by(0)))} fill={v>0?up:down} opacity=".78"/>:null)}</>}
  {lines.map(line=>{let connected=false;const path=line.values.map((v,i)=>{if(!valid(v)){connected=false;return '';}const cmd=connected?'L':'M';connected=true;return cmd+x(i)+' '+y(v);}).join(' ');
   return <g key={line.color}><path d={path} fill="none" stroke={line.color} strokeWidth="1.6" vectorEffect="non-scaling-stroke"/>{line.values.map((v,i)=>valid(v)&&!valid(line.values[i-1])&&!valid(line.values[i+1])?<circle key={i} cx={x(i)} cy={y(v)} r="2" fill={line.color}/>:null)}</g>;})}
 </svg>;
}
export function IndexIndicators({chart,view}:{chart:any;view:ChartViewport|null}){
 const a=chart.analysis,start=view?.start??Math.max(0,chart.bars.length-60),end=start+(view?.count??60);
 const series=(key:string):Value[]=>a[key].slice(start,end);
 const last=(key:string)=>fmt(series(key).at(-1));
 return <div className="ix-panels"><section><h3>KD <small>9, 3, 3</small></h3><KDIndicator points={a.kd.slice(start,end)} dates={chart.bars.slice(start,end).map((b:Bar)=>b.date)} modeLabel={a.modeLabel} maxPoints={view?.count}/></section>
 <section><h3>MACD <small>12, 26, 9</small></h3><div className="ix-legend"><span>DIF {last('dif')}</span><span>DEM {last('dea')}</span><b className={colour(series('hist').at(-1))}>OSC {last('hist')}</b></div><MiniPlot label="MACD 快慢線與振盪柱" lines={[{values:series('dif'),color:gold},{values:series('dea'),color:blue}]} bars={series('hist')}/></section>
 <section><h3>RSI <small>6, 12</small></h3><div className="ix-legend"><span>RSI6 {last('rsi6')}</span><span>RSI12 {last('rsi12')}</span></div><MiniPlot label="RSI 6 與 12" lines={[{values:series('rsi6'),color:gold},{values:series('rsi12'),color:blue}]} domain={[0,100]}/></section></div>;
}
type Column={key:Exclude<keyof ChipDay,'date'>;label:string;unit:string;scale:number};
const institutions:Column[]=[['foreign','外資'],['trust','投信'],['dealer','自營商'],['total','合計']].map(([key,label])=>({key:key as Column['key'],label,unit:'億',scale:1e8}));
const margin:Column[]=[{key:'financingChange',label:'融資變動',unit:'億',scale:1e8},{key:'shortChange',label:'融券變動',unit:'張',scale:1},{key:'maintenance',label:'融資維持率',unit:'%',scale:1}];
const values=(days:ChipDay[],col:Column)=>days.map(day=>valid(day[col.key])?day[col.key]!/col.scale:null);
function Dates({days}:{days:ChipDay[]}){return <div className="ix-period"><time>{days[0]?.date}</time><time>{days.at(-1)?.date}</time></div>;}
function DailyCompare({days,bars}:{days:ChipDay[];bars:Bar[]}){
 const dated=new Map(bars.map(bar=>[bar.date,bar])),aligned=days.map(day=>dated.get(day.date)),real=aligned.filter((b):b is Bar=>!!b);
 if(!real.length)return <small>此期間尚無指數日 K</small>;
 const hi=Math.max(...real.map(b=>b.high)),lo=Math.min(...real.map(b=>b.low)),y=(v:number)=>hi===lo?42:80-(v-lo)/(hi-lo)*72,w=400/days.length;
 return <svg className="ix-plot" viewBox="0 0 400 86" preserveAspectRatio="none" role="img" aria-label="同交易日指數日 K">
  {aligned.map((b,i)=>{if(!b)return null;const x=w*(i+.5),c=b.close>=b.open?up:down;
   return <g key={b.date}><title>{b.date}　收 {fmt(b.close)}</title><line x1={x} x2={x} y1={y(b.high)} y2={y(b.low)} stroke={c}/><rect x={x-w*.29} y={Math.min(y(b.open),y(b.close))} width={w*.58} height={Math.max(1,Math.abs(y(b.open)-y(b.close)))} fill={c}/></g>;})}
 </svg>;
}
export function ChipHistoryPanel({days,bars,spot}:{days:ChipDay[];bars:Bar[];spot:boolean}){
 const columns=spot?institutions:margin,rows=days.slice(-30),latest=rows.at(-1),preview=rows.slice(-10).reverse();
 return <div className="ix-panels">{spot&&<div className="ix-inst-summary">{columns.map(col=>{const v=latest?.[col.key];return <div key={col.key}><small>{col.label}（億）</small><b className={colour(v)}>{sign(valid(v)?v/col.scale:null)}</b></div>;})}</div>}
 <section><h3>指數日 K <small>{latest?.date}</small></h3><DailyCompare days={rows} bars={bars}/><Dates days={rows}/></section>
 {columns.slice(0,3).map(col=>{const vs=values(rows,col),v=vs.at(-1),known=vs.filter(valid),delta=col.key!=='maintenance';
  const balance=col.key==='financingChange'?'financingBalance':col.key==='shortChange'?'shortBalance':null;
  const bs=balance?values(rows,{...col,key:balance}):[],digits=col.unit==='張'?0:2;
  return <section key={col.key}><h3>{balance?col.label.slice(0,2):col.label}<small>{col.unit}</small></h3><div className="ix-legend">
   {spot&&<span>{known.length} 日累計 {known.length?sign(known.reduce((s,n)=>s+n,0)):'—'}</span>}
   {balance&&<span>餘額 {fmt(bs.at(-1),digits)}</span>}
   <b className={delta?colour(v):''}>{delta?spot?'當日 ':'變動 ':'最新 '}{delta?sign(v,digits):fmt(v)} {col.unit}</b></div>
   <MiniPlot label={col.label} bars={delta?vs:undefined} lines={balance?[{values:bs,color:gold}]:delta?[]:[{values:vs,color:blue}]} separate={!!balance}/><Dates days={rows}/></section>;
 })}
 <section><h3>近 10 日{spot?'法人買賣超':'融資融券'}</h3><div className="ix-table-wrap"><table><thead><tr><th>日期</th>{columns.map(c=><th key={c.key}>{c.label}<small>（{c.unit}）</small></th>)}</tr></thead><tbody>{preview.map(row=><tr key={row.date}><th>{row.date.slice(5)}</th>{columns.map(c=>{const v=values([row],c)[0];return <td key={c.key} className={c.key==='maintenance'?'':colour(v)}>{c.key==='maintenance'?fmt(v):sign(v,c.unit==='張'?0:2)}</td>;})}</tr>)}</tbody></table></div>{!rows.length&&<small>尚無此市場已公布的紀錄</small>}</section></div>;
}
