import {useId,useState} from 'react';
import type {IndexBar as Bar} from '@/lib/index-tape';

const price=(n:number)=>n.toLocaleString('zh-TW',{minimumFractionDigits:2,maximumFractionDigits:2});
const red='var(--ix-up)', green='var(--ix-down)';
const minute=(bar:Bar)=>Number(bar.date.slice(11,13))*60+Number(bar.date.slice(14,16))-540;
const ticks=[[0,'09:00'],[60,'10:00'],[120,'11:00'],[180,'12:00'],[240,'13:00'],[270,'13:30']] as const;
export function IndexTrend({bars,previous,mini=false,interactive=false}:{bars:Bar[];previous:number|null;mini?:boolean;interactive?:boolean}){
 const id=useId().replace(/:/g,''),[selected,setSelected]=useState<number|null>(null);
 if(!bars.length)return <small className="ix-empty">{mini?'—':'分時走勢尚未取得'}</small>;
 const highs=bars.map(b=>b.high),lows=bars.map(b=>b.low),hi=Math.max(...highs),lo=Math.min(...lows);
 const top=Math.max(hi,previous??hi),bottom=Math.min(lo,previous??lo),height=mini?80:155;
 const left=mini?2:54,right=mini?398:394, x=(min:number)=>left+min/270*(right-left);
 const y=(p:number)=>18+(top-p)/(top-bottom||1)*height;
 const mid=previous===null?height+18:y(previous),tail=bars.length-1;
 const curve=bars.map((b,i)=>(i?'L':'M')+x(minute(b))+' '+y(b.close)).join(' ');
 const area=curve+' L'+x(minute(bars[tail]))+' '+mid+' L'+x(minute(bars[0]))+' '+mid+' Z';
 const focus=bars[selected??tail]??bars[tail],delta=previous==null?null:focus.close-previous;
 const useShares=bars.some(b=>!b.volumeBasisPending&&b.volume>0);
 const useFive=!useShares&&!bars.some(b=>(b.turnoverValue??0)>0)&&bars.some(b=>(b.fiveMinuteVolume??0)>0);
 const volumes=bars.map(b=>useShares?(b.volumeBasisPending?null:b.volume):useFive?b.fiveMinuteVolume??null:b.turnoverValue??null);
 const maxVolume=Math.max(0,...volumes.map(v=>v??0));
 const locate=(event:React.PointerEvent<SVGSVGElement>)=>{
  if(!interactive)return;
  const svg=event.currentTarget,ctm=svg.getScreenCTM();if(!ctm)return;
  const p=svg.createSVGPoint();p.x=event.clientX;p.y=event.clientY;
  const target=(p.matrixTransform(ctm.inverse()).x-left)/(right-left)*270;
  setSelected(bars.reduce((best,b,i)=>Math.abs(minute(b)-target)<Math.abs(minute(bars[best])-target)?i:best,0));
 };
 return <div className={'ix-trend'+(mini?' ix-mini':'')}>
  {interactive&&<div className="ix-readout"><time>{focus.date.slice(11,16)}</time><span>價 <b>{price(focus.close)}</b></span>
   {delta!==null&&previous!==null&&previous>0&&<b className={delta>0?'ix-up':delta<0?'ix-down':''}>{delta>0?'▲':delta<0?'▼':'平 '}{price(Math.abs(delta))} ({delta>0?'+':''}{price(100*delta/previous)}%)</b>}
   <span>量 {focus.turnoverValue!=null?price(focus.turnoverValue/1e8)+' 億':useShares&&!focus.volumeBasisPending?focus.volume.toLocaleString()+' 股':useFive&&focus.fiveMinuteVolume!=null?focus.fiveMinuteVolume.toLocaleString()+' 股（5 分）':'—'}</span></div>}
  <svg viewBox={'0 0 400 '+(mini?110:240)} role="img" aria-label="盤中指數、昨收與成交量" onPointerDown={e=>{if(interactive)e.currentTarget.setPointerCapture(e.pointerId);locate(e);}} onPointerMove={locate} style={{touchAction:interactive?'pan-y':undefined}}>
   <defs>{[red,green].map((color,i)=><g key={color}><clipPath id={id+'c'+i}><rect x={left} y={i?mid:0} width={right-left} height={i?195-mid:mid}/></clipPath><linearGradient id={id+'g'+i} x1="0" y1={i?'1':'0'} x2="0" y2={i?'0':'1'}><stop stopColor={color} stopOpacity=".42"/><stop offset="1" stopColor={color} stopOpacity=".04"/></linearGradient></g>)}</defs>
   {!mini&&<g stroke="var(--ix-line)">{ticks.map(([m])=><line key={m} x1={x(m)} x2={x(m)} y1="10" y2="218"/>)}{[18,57,96,135,173,218].map(v=><line key={v} x1={left} x2={right} y1={v} y2={v}/>)}</g>}
   {previous!==null&&<g><line x1={left} x2={right} y1={mid} y2={mid} stroke="var(--text-secondary)" strokeDasharray="4 4"/>{!mini&&<text x={left-4} y={mid-4} textAnchor="end" fill="var(--text-secondary)">昨收<tspan x={left-4} dy="12">{price(previous)}</tspan></text>}</g>}
   {(previous===null?['var(--mm-blue)']:[red,green]).map((color,i)=><g key={color} clipPath={previous===null?undefined:'url(#'+id+'c'+i+')'}><path d={area} fill={previous===null?'none':'url(#'+id+'g'+i+')'}/><path d={curve} fill="none" stroke={color} strokeWidth={mini?2.5:1.7} vectorEffect="non-scaling-stroke"/></g>)}
   {!mini&&<>{[[hi,highs.indexOf(hi),-5],[lo,lows.indexOf(lo),12]].map(([v,i,offset])=><text key={offset} x={Math.min(right-30,Math.max(left+30,x(minute(bars[i]))))} y={y(v)+offset} textAnchor="middle" fill="var(--text-primary)">{offset<0?'高 ':'低 '}{price(v)}</text>)}
   {maxVolume>0&&volumes.map((v,i)=>v!=null&&v>0?<rect key={bars[i].date} x={x(minute(bars[i]))} y={218-v/maxVolume*30} width={useFive?4:1.25} height={v/maxVolume*30} fill="var(--mm-amber)" opacity=".58"/>:null)}
   <text x={left-4} y="213" textAnchor="end" fill="var(--text-secondary)">{maxVolume?useShares?'成交股數':useFive?'5 分股數':'成交金額':'量 —'}</text>
   {ticks.map(([m,label])=><text key={m} x={x(m)} y="236" textAnchor={m===270?'end':'middle'} fill="var(--text-secondary)">{label}</text>)}
   {interactive&&<g><line x1={x(minute(focus))} x2={x(minute(focus))} y1="10" y2="218" stroke="var(--text-secondary)" strokeDasharray="2 3"/><circle cx={x(minute(focus))} cy={y(focus.close)} r="3" fill="var(--text-primary)"/></g>}</>}
  </svg>
 </div>;
}


export function DailyIndexTrend({bars,mini=false}:{bars:Bar[];mini?:boolean}){
 const [focusDay,setFocusDay]=useState('');
 // Only completed daily closes form the fallback trend; live OHLC is in the quote card.
 const recent=bars.filter(bar=>!bar.provisional).slice(-20);
 if(!recent.length)return <small className="ix-empty">{mini?'—':'近期收盤資料尚未取得'}</small>;
 const points=recent.map(bar=>bar.close),low=Math.min(...points),high=Math.max(...points);
 const selected=recent.findIndex(bar=>bar.date===focusDay);
 const index=selected<0?recent.length-1:selected,focus=recent[index];
 const previous=focus.previousClose??recent[index-1]?.close;
 const change=previous!=null?focus.close-previous:null;
 const width=400,height=mini?92:180,pad=mini?8:24;
 const x=(i:number)=>recent.length===1?width/2:pad+(width-2*pad)*i/(recent.length-1);
 const y=(value:number)=>high===low?height/2:14+(height-36)*(high-value)/(high-low);
 const trace=recent.map((bar,i)=>(i?'L':'M')+x(i)+' '+y(bar.close)).join(' ');
 const period=`近 ${recent.length} 個交易日收盤`;

 function locate(event:React.PointerEvent<SVGSVGElement>){
  if(mini)return;
  const matrix=event.currentTarget.getScreenCTM();
  if(!matrix)return;
  const point=event.currentTarget.createSVGPoint();
  point.x=event.clientX;point.y=event.clientY;
  const offset=(point.matrixTransform(matrix.inverse()).x-pad)/(width-2*pad);
  const slot=Math.max(0,Math.min(recent.length-1,Math.round(offset*(recent.length-1))));
  setFocusDay(recent[slot].date);
 }
 return <div className={'ix-trend ix-daily-trend'+(mini?' ix-mini':'')}>
  <small title={period}>{mini?`近 ${recent.length} 日收盤`:period}</small>
  {!mini&&<div className="ix-readout">
   <time>{focus.date}</time><span>收盤 <b>{price(focus.close)}</b></span>
   {change!==null&&previous&&<b className={change>0?'ix-up':change<0?'ix-down':''}>{change>0?'+':''}{price(change)}（{change>0?'+':''}{price(change/previous*100)}%）</b>}
  </div>}
  <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={period}
   style={{touchAction:mini?undefined:'pan-y'}} onPointerMove={locate}
   onPointerDown={e=>{if(!mini)e.currentTarget.setPointerCapture(e.pointerId);locate(e);}}>
   {!mini&&[14,50,86,122,158].map(level=><line key={level} x1={pad} x2={width-pad} y1={level} y2={level} stroke="var(--ix-line)"/>)}
   <path d={trace} fill="none" stroke="var(--mm-blue)" strokeWidth={mini?2.25:1.75} vectorEffect="non-scaling-stroke"/>
   {!mini&&<line x1={x(index)} x2={x(index)} y1={14} y2={158} stroke="var(--text-secondary)" strokeDasharray="3 3"/>}
   <circle cx={x(index)} cy={y(focus.close)} r={mini?5:3} fill="var(--mm-blue)"/>
   {!mini&&[0,Math.floor(recent.length/2),recent.length-1].filter((i,j,all)=>all.indexOf(i)===j)
    .map(i=><text key={i} x={x(i)} y={176} textAnchor={i===0?'start':i===recent.length-1?'end':'middle'}
      fill="var(--text-secondary)">{recent[i].date.slice(5).replace('-','/')}</text>)}
  </svg>
 </div>;
}
