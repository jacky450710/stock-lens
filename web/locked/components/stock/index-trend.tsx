import {useId,useState} from 'react';
import type {Bar} from '@/lib/analysis';

const price=(n:number)=>n.toLocaleString('zh-TW',{maximumFractionDigits:2});
const red='#ff856c', green='#45d7ac';
const minute=(bar:Bar)=>Number(bar.date.slice(11,13))*60+Number(bar.date.slice(14,16))-540;

export function IndexTrend({bars,previous,mini=false,interactive=false}:{bars:Bar[];previous:number|null;mini?:boolean;interactive?:boolean}){
 const id=useId().replace(/:/g,''),[selected,setSelected]=useState<number|null>(null);
 if(!bars.length)return <small className="ix-empty">{mini?'—':'分時走勢尚未取得'}</small>;
 const highs=bars.map(b=>b.high),lows=bars.map(b=>b.low),hi=Math.max(...highs),lo=Math.min(...lows);
 const top=Math.max(hi,previous??hi),bottom=Math.min(lo,previous??lo),span=top-bottom||1;
 const x=(i:number)=>5+minute(bars[i])/270*390,y=(p:number)=>20+(top-p)/span*76;
 const mid=previous===null?97:y(previous),last=bars.length-1;
 const curve=bars.map((b,i)=>(i?'L':'M')+x(i)+' '+y(b.close)).join(' ');
 const area=curve+' L'+x(last)+' '+mid+' L'+x(0)+' '+mid+' Z';
 const maxVolume=Math.max(...bars.map(b=>b.volume),0);
 const focus=selected===null?null:bars[selected];
 const locate=(event:React.PointerEvent<SVGSVGElement>)=>{
  if(!interactive)return;
  const rect=event.currentTarget.getBoundingClientRect(),target=((event.clientX-rect.left)/rect.width*400-5)/390*270;
  setSelected(bars.reduce((best,b,i)=>Math.abs(minute(b)-target)<Math.abs(minute(bars[best])-target)?i:best,0));
 };
 return <div className={'ix-trend'+(mini?' ix-mini':'')}>
  <svg viewBox={'0 0 400 '+(mini?110:147)} role="img" aria-label="盤中指數與昨收比較" onPointerDown={e=>{if(interactive)e.currentTarget.setPointerCapture(e.pointerId);locate(e);}} onPointerMove={locate} style={{touchAction:interactive?'pan-y':undefined}}>
   <defs>{[red,green].map((color,i)=><g key={color}><clipPath id={id+'c'+i}><rect x="0" y={i?mid:0} width="400" height={i?110-mid:mid}/></clipPath><linearGradient id={id+'g'+i} x1="0" y1={i?'1':'0'} x2="0" y2={i?'0':'1'}><stop stopColor={color} stopOpacity=".45"/><stop offset="1" stopColor={color} stopOpacity=".04"/></linearGradient></g>)}</defs>
   {previous!==null&&<line x1="4" x2="396" y1={mid} y2={mid} stroke="#91a1b4" strokeDasharray="4 4" opacity=".65"/>}
   {(previous===null?['#86bff3']:[red,green]).map((color,i)=><g key={color} clipPath={previous===null?undefined:'url(#'+id+'c'+i+')'}><path d={area} fill={previous===null?'none':'url(#'+id+'g'+i+')'}/><path d={curve} fill="none" stroke={color} strokeWidth={mini?3:1.7} vectorEffect="non-scaling-stroke"/></g>)}
   {!mini&&<>{[[hi,highs.indexOf(hi),-5],[lo,lows.indexOf(lo),12]].map(([v,i,offset])=><text key={offset} x={Math.min(359,Math.max(40,x(i)))} y={y(v)+offset} textAnchor="middle" fill="#e2eaf5">{offset<0?'高 ':'低 '}{price(v)}</text>)}
   {maxVolume>0&&bars.map((bar,i)=><rect key={bar.date} x={x(i)} y={129-bar.volume/maxVolume*16} width="1.4" height={bar.volume/maxVolume*16} fill={bar.close>=bar.open?red:green} opacity=".75"/>)}
   {!maxVolume&&<text x="5" y="127" fill="#9aa9bc">分時成交量未提供</text>}
   <text x="4" y="145" fill="#aab8c9">09:00</text><text x="396" y="145" textAnchor="end" fill="#aab8c9">13:30</text>
   {focus&&selected!==null&&<g><line x1={x(selected)} x2={x(selected)} y1="7" y2="130" stroke="#aab8c9" strokeDasharray="2 3"/><circle cx={x(selected)} cy={y(focus.close)} r="3" fill="#fff"/></g>}</>}
  </svg>
  {interactive&&<small>{focus?focus.date.slice(11,16)+' · '+price(focus.close)+' 點':'滑動查價'}{previous!==null?'　昨收 '+price(previous):''}</small>}
 </div>;
}
