import {useMemo,useRef,useState,type PointerEvent,type KeyboardEvent} from 'react';
import {KDIndicator} from './kd-indicator';
import type {Bar} from '@/lib/analysis';
import {macdPlotWindow} from '@/lib/chart-view';
import {panViewport,resetViewport,type ChartViewport} from '@/lib/chart-viewport';
import {chartGestureAxis} from '@/lib/chart-touch';
import type {ChipDay} from '@/lib/index-tape';

const valid=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
const fmt=(n:unknown,d=2)=>valid(n)?n.toLocaleString('zh-TW',{minimumFractionDigits:d,maximumFractionDigits:d}):'—';
const sign=(n:unknown,d=2)=>valid(n)?(n>0?'+':'')+fmt(n,d):'—';
const colour=(n:unknown)=>valid(n)&&n!==0?n>0?'ix-up':'ix-down':'';
const gold='var(--mm-amber)',blue='var(--mm-blue)',up='var(--ix-up)',down='var(--ix-down)';
type Value=number|null|undefined;
type Line={values:Value[];color:string};
function MiniPlot({label,lines=[],bars,domain,separate=false,focus=null}:{label:string;lines?:Line[];bars?:Value[];domain?:[number,number];separate?:boolean;focus?:number|null}){
 const count=bars?.length??lines[0]?.values.length??0;
 const heights=lines.flatMap(line=>line.values.filter(valid));
 const range=(values:number[])=>{const low=Math.min(...values),high=Math.max(...values);return (v:number)=>!values.length||high===low?42:78-(v-low)/(high-low)*70;};
 const values=domain??[...heights,...(bars&&!separate?[0,...bars.filter(valid)]:[])];
 const y=range(values),by=separate?range([0,...(bars?.filter(valid)??[])]):y;
 const x=(i:number)=>(i+.5)*400/count;
 const focusedLine=focus===null?null:lines.find(line=>valid(line.values[focus]));
 const focusedBar=focus===null?null:bars?.[focus];
 const marker=focus===null?null:focusedLine?y(focusedLine.values[focus]!):valid(focusedBar)?by(focusedBar):null;
 if(!count)return <small>本期未公布</small>;
 return <svg className="ix-plot" viewBox="0 0 400 84" preserveAspectRatio="none" role="img" aria-label={label}>
  {[12,42,74].map(v=><line key={v} x1="0" x2="400" y1={v} y2={v} stroke="var(--ix-line)"/>)}
  {bars&&<><line x1="0" x2="400" y1={by(0)} y2={by(0)} stroke="var(--text-secondary)" opacity=".45"/>
  {bars.map((v,i)=>valid(v)&&v!==0?<rect key={i} x={x(i)-150/count} y={Math.min(by(0),by(v))} width={300/count} height={Math.max(.8,Math.abs(by(v)-by(0)))} fill={v>0?up:down} opacity=".78"/>:null)}</>}
  {lines.map(line=>{let connected=false;const path=line.values.map((v,i)=>{if(!valid(v)){connected=false;return '';}const cmd=connected?'L':'M';connected=true;return cmd+x(i)+' '+y(v);}).join(' ');
   return <g key={line.color}><path d={path} fill="none" stroke={line.color} strokeWidth="1.6" vectorEffect="non-scaling-stroke"/>{line.values.map((v,i)=>valid(v)&&!valid(line.values[i-1])&&!valid(line.values[i+1])?<circle key={i} cx={x(i)} cy={y(v)} r="2" fill={line.color}/>:null)}</g>;})}
  {!heights.length&&!bars?.some(valid)&&<text x="200" y="48" textAnchor="middle" className="ix-chart-muted">本期未公布</text>}
  {focus!==null&&<Crosshair x={x(focus)} y={marker} height={84}/>}
 </svg>;
}
function Crosshair({x,y,height}:{x:number;y:number|null;height:number}){
 return <g className="ix-crosshair" aria-hidden="true">
  <line x1={x} x2={x} y1={0} y2={height}/>
  {y!==null&&<><line x1={0} x2={400} y1={y} y2={y}/><circle cx={x} cy={y} r={2.4}/></>}
 </g>;
}
export function IndexIndicators({chart,view}:{chart:any;view:ChartViewport|null}){
 const a=chart.analysis,start=view?.start??Math.max(0,chart.bars.length-60),end=start+(view?.count??60);
 const series=(key:string):Value[]=>a[key].slice(start,end);
 const last=(key:string)=>fmt(series(key).at(-1));
 const macd=macdPlotWindow(a,start,end);
 return <div className="ix-panels"><section><h3>KD <small>9, 3, 3</small></h3><KDIndicator points={a.kd.slice(start,end)} dates={chart.bars.slice(start,end).map((b:Bar)=>b.date)} modeLabel={a.modeLabel} maxPoints={view?.count}/></section>
 <section><h3>MACD <small>12, 26, 9</small></h3><div className="ix-legend"><span>DIF {fmt(macd.dif.at(-1))}</span><span>DEM {fmt(macd.dea.at(-1))}</span><b className={colour(macd.hist.at(-1))}>OSC {fmt(macd.hist.at(-1))}</b></div><MiniPlot label="MACD 快慢線與振盪柱" lines={[{values:macd.dif,color:gold},{values:macd.dea,color:blue}]} bars={macd.hist}/></section>
 <section><h3>RSI <small>6, 12</small></h3><div className="ix-legend"><span>RSI6 {last('rsi6')}</span><span>RSI12 {last('rsi12')}</span></div><MiniPlot label="RSI 6 與 12" lines={[{values:series('rsi6'),color:gold},{values:series('rsi12'),color:blue}]} domain={[0,100]}/></section></div>;
}
type Column={key:Exclude<keyof ChipDay,'date'>;label:string;unit:string;scale:number};
const institutions:Column[]=[['foreign','外資'],['trust','投信'],['dealer','自營商'],['total','合計']].map(([key,label])=>({key:key as Column['key'],label,unit:'億',scale:1e8}));
const margin:Column[]=[{key:'financingChange',label:'融資變動',unit:'億',scale:1e8},{key:'shortChange',label:'融券變動',unit:'張',scale:1},{key:'maintenance',label:'融資維持率',unit:'%',scale:1}];
const values=(days:ChipDay[],col:Column)=>days.map(day=>valid(day[col.key])?day[col.key]!/col.scale:null);
function Dates({days}:{days:ChipDay[]}){return <div className="ix-period"><time>{days[0]?.date}</time><time>{days.at(-1)?.date}</time></div>;}
function DailyCompare({aligned,focus}:{aligned:(Bar|undefined)[];focus:number|null}){
 const real=aligned.filter((bar):bar is Bar=>!!bar);
 if(!aligned.length)return <small>此期間尚無指數日 K</small>;
 const hi=Math.max(...real.map(bar=>bar.high)),lo=Math.min(...real.map(bar=>bar.low));
 const y=(value:number)=>hi===lo?42:80-(value-lo)/(hi-lo)*72;
 const width=400/aligned.length,selected=focus===null?null:aligned[focus];
 return <svg className="ix-plot" viewBox="0 0 400 86" preserveAspectRatio="none" role="img" aria-label="同交易日指數日 K">
  {aligned.map((bar,index)=>{
   if(!bar)return null;
   const x=width*(index+.5),color=bar.close>=bar.open?up:down;
   return <g key={bar.date}><line x1={x} x2={x} y1={y(bar.high)} y2={y(bar.low)} stroke={color}/>
    <rect x={x-width*.29} y={Math.min(y(bar.open),y(bar.close))} width={width*.58}
     height={Math.max(1,Math.abs(y(bar.open)-y(bar.close)))} fill={color}/></g>;
  })}
  {!real.length&&<text x="200" y="48" textAnchor="middle" className="ix-chart-muted">此期間尚無指數日 K</text>}
  {focus!==null&&<Crosshair x={width*(focus+.5)} y={selected?y(selected.close):null} height={86}/>}
 </svg>;
}

type Drag={pointer:number;x:number;y:number;view:ChartViewport;axis:ReturnType<typeof chartGestureAxis>};

export function ChipHistoryPanel({days,bars,spot,indexLabel}:{days:ChipDay[];bars:Bar[];spot:boolean;indexLabel:string}){
 const columns=spot?institutions:margin;
 const rows=useMemo(()=>days.slice(-30).sort((a,b)=>a.date.localeCompare(b.date)),[days]);
 const datedBars=useMemo(()=>new Map(bars.map(bar=>[bar.date,bar])),[bars]);
 const latest=rows.at(-1),preview=rows.slice(-10).reverse();
 const [offset,setOffset]=useState(0),[selected,setSelected]=useState<string|null>(null);
 const drag=useRef<Drag|null>(null);
 const initial=resetViewport(rows.length,18);
 const view={...initial,start:Math.max(0,initial.start-offset)};
 const visible=rows.slice(view.start,view.start+view.count);
 const focused=visible.findIndex(row=>row.date===selected);
 const index=focused<0?visible.length-1:focused;
 const day=visible[index],focus=focused>=0?focused:null,chosen=day&&datedBars.get(day.date);

 function select(clientX:number,surface:HTMLDivElement,next:ChartViewport){
  const {left,width}=surface.getBoundingClientRect();
  if(width<=0||next.count===0)return;
  const slot=Math.max(0,Math.min(next.count-1,Math.floor((clientX-left)/width*next.count)));
  setSelected(rows[next.start+slot]?.date??null);
 }
 function pointerDown(event:PointerEvent<HTMLDivElement>){
  if(event.button!==0||drag.current||!view.count)return;
  event.currentTarget.setPointerCapture(event.pointerId);
  drag.current={pointer:event.pointerId,x:event.clientX,y:event.clientY,view,axis:'pending'};
 }
 function pointerMove(event:PointerEvent<HTMLDivElement>){
  const gesture=drag.current;
  if(!gesture){
   if(event.pointerType==='mouse')select(event.clientX,event.currentTarget,view);
   return;
  }
  if(gesture.pointer!==event.pointerId)return;
  const dx=event.clientX-gesture.x,dy=event.clientY-gesture.y;
  gesture.axis=chartGestureAxis(dx,dy,gesture.axis);
  if(gesture.axis!=='horizontal')return;
  const next=panViewport(gesture.view,rows.length,dx,event.currentTarget.getBoundingClientRect().width);
  setOffset(initial.start-next.start);
  select(event.clientX,event.currentTarget,next);
 }
 function pointerUp(event:PointerEvent<HTMLDivElement>){
  if(drag.current?.pointer!==event.pointerId)return;
  if(drag.current.axis==='pending')select(event.clientX,event.currentTarget,view);
  drag.current=null;
 }
 function endGesture(event:PointerEvent<HTMLDivElement>){
  if(drag.current?.pointer===event.pointerId)drag.current=null;
 }
 function keyDown(event:KeyboardEvent<HTMLDivElement>){
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)||!rows.length)return;
  event.preventDefault();
  const active=view.start+Math.max(index,0);
  const next=event.key==='Home'?0:event.key==='End'?rows.length-1:
   Math.max(0,Math.min(rows.length-1,active+(event.key==='ArrowLeft'?-1:1)));
  const start=Math.max(0,Math.min(initial.start,next<view.start?next:Math.max(view.start,next-view.count+1)));
  setOffset(initial.start-start);
  setSelected(rows[next].date);
 }
 const gestureProps={className:'ix-chart-interactive',tabIndex:0,onPointerDown:pointerDown,onPointerMove:pointerMove,
  onPointerUp:pointerUp,onPointerCancel:endGesture,onLostPointerCapture:endGesture,onKeyDown:keyDown};

 return <div className="ix-panels">{spot&&<small>{indexLabel==="加權指數"?"歷史外資（不含外資自營商）":"外資（含外資自營商）"}</small>}{spot&&<div className="ix-inst-summary">{columns.map(col=>{const v=latest?.[col.key];return <div key={col.key}><small>{col.label}（億）</small><b className={colour(v)}>{sign(valid(v)?v/col.scale:null)}</b></div>;})}</div>}
 <section>
  <h3>{indexLabel}日 K <small>{day?.date}</small></h3>
  <div className="ix-legend">{[['開',chosen?.open],['高',chosen?.high],['低',chosen?.low],['收',chosen?.close]].map(([label,value])=><span key={String(label)}>{label} <b>{fmt(value)}</b></span>)}</div>
  <div {...gestureProps} aria-label={indexLabel+'日 K，左右檢視歷史'}><DailyCompare aligned={visible.map(row=>datedBars.get(row.date))} focus={focus}/></div>
  <Dates days={visible}/>
 </section>
 {columns.slice(0,3).map(col=>{
  const vs=values(visible,col),v=vs[index],known=values(rows.slice(0,view.start+index+1),col).filter(valid),delta=col.key!=='maintenance';
  const balance=col.key==='financingChange'?'financingBalance':col.key==='shortChange'?'shortBalance':null;
  const bs=balance?values(visible,{...col,key:balance}):[],digits=col.unit==='張'?0:2;
  return <section key={col.key}>
   <h3>{balance?col.label.slice(0,2):col.label}<small>{day?.date} · {col.unit}</small></h3>
   <div className="ix-legend">
    {spot&&<span>{known.length} 日累計 <b>{known.length?sign(known.reduce((sum,amount)=>sum+amount,0)):'—'}</b></span>}
    {balance&&<span>餘額 <b>{fmt(bs[index],digits)}</b></span>}
    {delta?<b className={colour(v)}>{spot?'當日 ':'變動 '}{sign(v,digits)} {col.unit}</b>:
     <b title="當日收盤計算的融資證券市值 ÷ 市場融資餘額">{valid(v)?fmt(v)+'%':'—'}</b>}
   </div>
   <div {...gestureProps} aria-label={col.label+'，左右檢視歷史'}>
    <MiniPlot label={delta?col.label:col.label+'（%）'} bars={delta?vs:undefined} lines={balance?[{values:bs,color:gold}]:delta?[]:[{values:vs,color:blue}]} separate={!!balance} focus={focus}/>
   </div>
   <Dates days={visible}/>
  </section>;
 })}
 <section><h3>近 10 日{spot?'法人買賣超':'融資融券'}</h3><div className="ix-table-wrap"><table><thead><tr><th>日期</th>{columns.map(c=><th key={c.key}>{c.label}<small>（{c.unit}）</small></th>)}</tr></thead><tbody>{preview.map(row=><tr key={row.date}><th>{row.date.slice(5)}</th>{columns.map(c=>{const v=values([row],c)[0];return <td key={c.key} className={c.key==='maintenance'?'':colour(v)}>{c.key==='maintenance'?fmt(v):sign(v,c.unit==='張'?0:2)}</td>;})}</tr>)}</tbody></table></div>{!rows.length&&<small>尚無此市場已公布的紀錄</small>}</section></div>;
}
