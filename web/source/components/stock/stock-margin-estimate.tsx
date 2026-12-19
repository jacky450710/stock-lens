'use client';
import {useState,type PointerEvent} from 'react';
import type {StockMarginEstimate} from '@/lib/nas-institutional-reader';
import {ChartFrame,chartSelection,chartTicks} from './visuals/chart-frame';

const warning=130,caution=140;
const percent=(value:number|null|undefined)=>value==null?'—':value.toFixed(1)+'%';
const cost=(value:number|null|undefined)=>value==null?'—':value.toLocaleString('zh-TW',{minimumFractionDigits:2,maximumFractionDigits:2})+' 元';

export function StockMarginEstimateCard({data,market,availability}:{availability?:string;data?:StockMarginEstimate;market?:string}){
 const [selected,setSelected]=useState<string|null>(null);
 const rows=data?.history??[],values=rows.flatMap(row=>row[2]===null?[]:[row[2]]);
 const unavailable=rows.flatMap(([date,,rate])=>rate===null?[date.slice(5).replace('-','/')]:[]);
 const active=Math.max(0,rows.findIndex(row=>row[0]===(selected??data?.tradeDate)));
 const focus=rows[active];
 const risk=data?.estMaintenance??null;
 const missing=!data?(availability==='missing'?'尚缺個股融資餘額與進出歷史。':
  availability==='invalid'?'融資歷史與最新資料未通過一致性檢查。':
  availability==='unavailable'?'暫時無法讀取個股融資歷史。':'正在讀取個股融資資料…'):
  data.marginBalance===0?'當日融資餘額為零，無須推估。':
  risk===null||data.estMarginCost==null?'缺少有效收盤價或融資進出資料，無法推估。':null;
 const label=risk===null?null:risk<warning?'追繳警戒':risk<caution?'偏低':null;
 const width=340,left=43,right=326,top=13,bottom=126;
 const max=Math.max(135,...values),min=Math.min(125,...values),space=Math.max(5,(max-min)*.09);
 const x=(i:number)=>rows.length===1?(left+right)/2:left+i*(right-left)/Math.max(1,rows.length-1);
 const y=(n:number)=>top+(max+space-n)*(bottom-top)/(max-min+2*space);
 const path=rows.map((row,i)=>row[2]===null?'':`${i===0||rows[i-1][2]===null?'M':'L'}${x(i)},${y(row[2])}`).join(' ');
 const loan=data?.loanRatio??(market==='上市'?.60:market==='上櫃'?.50:null);

 function locate(event:PointerEvent<SVGSVGElement>){
  const rect=event.currentTarget.getBoundingClientRect(),scale=rect.width/width;
  setSelected(rows[chartSelection(event.clientX,rect.left+left*scale,(right-left)*scale,rows.length)][0]);
 }

 return <ChartFrame title="融資維持率（推估）" date={data?.tradeDate} className="stock-margin">
  {missing&&<p role="status" className="stock-margin-note">{missing}</p>}
  {(!missing||values.length>0)&&<div className="stock-margin-metrics">
   <div><span>最新維持率</span><strong data-risk={label==='追繳警戒'?'danger':label?'caution':undefined}>{percent(risk)}</strong>
    {label&&<small data-risk={label==='追繳警戒'?'danger':'caution'}>{label}</small>}</div>
   <div><span>推估融資成本</span><strong>{cost(data?.estMarginCost)}</strong></div>
   <div><span>預設融資成數</span><strong>{loan===null?'—':Math.round(100*loan)+'%'}</strong></div>
  </div>}
  {values.length>0&&<>
   <svg className="stock-margin-plot" viewBox={`0 0 ${width} 151`} tabIndex={0} role="group" aria-label="近 30 日推估融資維持率，滑動或用左右鍵查價"
    onPointerDown={event=>{event.currentTarget.setPointerCapture(event.pointerId);locate(event);}}
    onPointerMove={locate} onKeyDown={event=>{
     if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;
     event.preventDefault();
     const index=Math.max(0,Math.min(rows.length-1,active+(event.key==='ArrowLeft'?-1:1)));
     setSelected(rows[index][0]);
    }}>
    <line x1={left} x2={right} y1={y(warning)} y2={y(warning)} className="stock-margin-threshold"/>
    <text x={left-6} y={y(warning)+4} textAnchor="end" className="stock-margin-axis">130%</text>
    <path d={path} fill="none" className="stock-margin-line"/>
    {rows.map((row,i)=>row[2]!==null&&(i===0||rows[i-1][2]===null)&&(i===rows.length-1||rows[i+1][2]===null)?
     <circle key={row[0]} cx={x(i)} cy={y(row[2])} r="2.4" className="stock-margin-point"/>:null)}
    {focus&&<line x1={x(active)} x2={x(active)} y1={top} y2={bottom} className="stock-margin-crosshair"/>}
    {focus?.[2]!=null&&<circle cx={x(active)} cy={y(focus[2])} r="4" className="stock-margin-point"/>}
    {chartTicks(rows.length).map(i=><text key={rows[i][0]} x={x(i)} y="145" textAnchor={i===0?'start':i===rows.length-1?'end':'middle'}
     className="stock-margin-axis">{rows[i][0].slice(5).replace('-','/')}</text>)}
   </svg>
   {focus&&<div className="stock-margin-reading" role="status"><time>{focus[0]}</time>
    {focus[2]===null?<span>當日無可用推估</span>:<><b>{percent(focus[2])}</b><span>成本 {cost(focus[1])}</span></>}
   </div>}
   {unavailable.length>0&&<p className="stock-margin-note">無可用推估 · {unavailable.join('、')}</p>}
  </>}
  {!!values.length&&<p className="stock-margin-note">依近期融資進出與預設成數推估</p>}
 </ChartFrame>;
}
