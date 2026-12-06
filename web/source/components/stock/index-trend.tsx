import {useId,useState,type PointerEvent} from 'react';
import type {IndexBar as Bar,IndexTape} from '@/lib/index-tape';

const price=(n:number)=>n.toLocaleString('zh-TW',{minimumFractionDigits:2,maximumFractionDigits:2});
const red='var(--ix-up)',green='var(--ix-down)';
const minute=(bar:Bar)=>Number(bar.date.slice(11,13))*60+Number(bar.date.slice(14,16))-540;
const ticks=[[0,'09:00'],[60,'10:00'],[120,'11:00'],[180,'12:00'],[270,'13:30']] as const;
const hasAmount=(value:number|null|undefined):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>=0;

type TrendProps={bars:Bar[];previous:number|null;mini?:boolean;interactive?:boolean;
 volumeBasis?:IndexTape['volumeBasis'];volumeMinutes?:number};

export function IndexTrend({bars,previous,mini=false,interactive=false,volumeBasis,volumeMinutes=1}:TrendProps){
 const id=useId().replace(/:/g,''),[selected,setSelected]=useState<number|null>(null);
 if(!bars.length)return <small className="ix-empty">{mini?'—':'當日分時走勢尚未取得'}</small>;
 const highs=bars.map(bar=>bar.high),lows=bars.map(bar=>bar.low),hi=Math.max(...highs),lo=Math.min(...lows);
 const top=Math.max(hi,previous??hi),bottom=Math.min(lo,previous??lo),height=mini?110:240;
 const left=mini?3:54,right=mini?397:392,x=(offset:number)=>left+offset*(right-left)/270;
 const chartTop=mini?5:16,chartBottom=mini?78:154;
 const volumeBase=mini?107:220,volumeHeight=mini?21:48;
 const y=(value:number)=>top===bottom?(chartTop+chartBottom)/2:chartTop+(top-value)*(chartBottom-chartTop)/(top-bottom);
 const mid=previous===null?chartBottom:y(previous),tail=bars.length-1;
 const firstMinute=minute(bars[0]),lastMinute=minute(bars[tail]);
 const curve=bars.map((bar,i)=>(i?'L':'M')+x(minute(bar))+' '+y(bar.close)).join(' ');
 const area=curve+' L'+x(lastMinute)+' '+mid+' L'+x(firstMinute)+' '+mid+' Z';
 const focus=bars[selected??tail]??bars[tail],delta=previous===null?null:focus.close-previous;
 const cash=bars.some(bar=>hasAmount(bar.turnoverValue));
 const shares=!cash&&bars.some(bar=>!bar.volumeBasisPending&&bar.volume>0);
 const five=!cash&&!shares&&bars.some(bar=>(bar.fiveMinuteVolume??0)>0);
 const period=cash?volumeMinutes:five?5:1;
 const volumes=bars.map(bar=>cash?bar.turnoverValue:shares?(bar.volumeBasisPending?null:bar.volume):bar.fiveMinuteVolume);
 // A closing-auction bar may be much larger than the rest of the session.
 // Keep the afternoon scale readable without changing the scrubber's raw amount.
 const sessionVolumes=volumes.filter((value,i):value is number=>{
  const offset=minute(bars[i]);
  return hasAmount(value)&&offset<270&&(period===1||offset+period<270);
 });
 const volumeCeiling=Math.max(0,...sessionVolumes)||Math.max(0,...volumes.filter(hasAmount));
 const estimated=cash&&volumeBasis==='minute-candles',focusMinute=minute(focus);
 const latestBucket=bars.findLastIndex((bar,i)=>{
  const offset=focusMinute-minute(bar);
  return hasAmount(volumes[i])&&offset>=0&&(offset<period||estimated&&focusMinute===270&&offset===period);
 });
 const focusVolume=volumes[latestBucket];
 const amountLabel=hasAmount(focusVolume)?cash?price(focusVolume/1e8)+' 億'+(estimated?`（${period} 分估算）`:''):
  focusVolume.toLocaleString()+' 股'+(five?'（5 分）':''):null;

 function locate(event:PointerEvent<SVGSVGElement>){
  if(!interactive)return;
  const svg=event.currentTarget,matrix=svg.getScreenCTM();
  if(!matrix)return;
  const point=svg.createSVGPoint();point.x=event.clientX;point.y=event.clientY;
  const target=(point.matrixTransform(matrix.inverse()).x-left)/(right-left)*270;
  setSelected(bars.reduce((best,bar,i)=>Math.abs(minute(bar)-target)<Math.abs(minute(bars[best])-target)?i:best,0));
 }
 return <div className={'ix-trend'+(mini?' ix-mini':'')}>
  {interactive&&<div className="ix-readout"><time>{focus.date.slice(11,16)}</time><span>價 <b>{price(focus.close)}</b></span>
   {delta!==null&&previous!==null&&previous>0&&<b className={delta>0?'ix-up':delta<0?'ix-down':''}>
    {delta>0?'▲':delta<0?'▼':'平 '}{price(Math.abs(delta))} ({delta>0?'+':''}{price(100*delta/previous)}%)</b>}
   {amountLabel&&<span>量 <b>{amountLabel}</b></span>}</div>}
  <svg viewBox={`0 0 400 ${height}`} role="img" aria-label="當日指數走勢、昨收與成交量"
   onPointerDown={event=>{if(interactive)event.currentTarget.setPointerCapture(event.pointerId);locate(event);}}
   onPointerMove={locate} style={{touchAction:interactive?'pan-y':undefined}}>
   <defs>{[red,green].map((color,i)=><g key={color}>
    <clipPath id={id+'c'+i}><rect x={left-1} y={i?mid:0} width={right-left+2} height={i?chartBottom+1-mid:mid}/></clipPath>
    <linearGradient id={id+'g'+i} x1="0" y1={i?'1':'0'} x2="0" y2={i?'0':'1'}>
     <stop stopColor={color} stopOpacity=".42"/><stop offset="1" stopColor={color} stopOpacity=".04"/>
    </linearGradient></g>)}</defs>
   {!mini&&<g stroke="var(--ix-line)">
    {ticks.map(([tick])=><line key={tick} x1={x(tick)} x2={x(tick)} y1="10" y2={volumeBase}/>)}
    {[chartTop,50,84,118,chartBottom,volumeBase-volumeHeight,volumeBase].map(level=><line key={level} x1={left} x2={right} y1={level} y2={level}/>)}
   </g>}
   {previous!==null&&<g>
    <line x1={left} x2={right} y1={mid} y2={mid} stroke="var(--text-secondary)" strokeDasharray="4 4"/>
    {!mini&&<text x={left-4} y={Math.max(11,mid-4)} textAnchor="end" fill="var(--text-secondary)">昨收
     <tspan x={left-4} dy="12">{price(previous)}</tspan></text>}
   </g>}
   {(previous===null?['var(--mm-blue)']:[red,green]).map((color,i)=><g key={color} clipPath={previous===null?undefined:'url(#'+id+'c'+i+')'}>
    {previous!==null&&<path d={area} fill={'url(#'+id+'g'+i+')'}/>}
    <path d={curve} fill="none" stroke={color} strokeWidth={mini?2.5:1.7} vectorEffect="non-scaling-stroke"/>
   </g>)}
   {bars.length===1&&<circle cx={x(firstMinute)} cy={y(bars[0].close)} r="2" fill="var(--mm-blue)"/>}
   {!mini&&[[hi,highs.indexOf(hi),-5],[lo,lows.indexOf(lo),12]].map(([value,i,offset])=><text key={offset}
    x={Math.min(right-32,Math.max(left+32,x(minute(bars[i]))))} y={y(value)+offset} textAnchor="middle"
    fill="var(--text-primary)">{offset<0?'高 ':'低 '}{price(value)}</text>)}
   {volumeCeiling>0&&volumes.map((value,i)=>{
    if(!hasAmount(value)||value===0)return null;
    const offset=minute(bars[i]),width=Math.max(.7,(x(Math.min(271,offset+period))-x(offset))*.82);
    const barHeight=volumeHeight*Math.min(1,value/volumeCeiling);
    return <rect key={bars[i].date} x={x(offset)} y={volumeBase-barHeight} width={width} height={barHeight}
     fill="var(--mm-amber)" opacity=".62"/>;
   })}
   {!mini&&<>
    {volumeCeiling>0&&<text x={left-4} y={volumeBase-3} textAnchor="end" fill="var(--text-secondary)">
     {cash?'成交金額':five?'5 分股數':'成交股數'}</text>}
    {ticks.map(([tick,label])=><text key={tick} x={x(tick)} y="237" textAnchor={tick===270?'end':'middle'}
     fill="var(--text-secondary)">{label}</text>)}
   </>}
   {interactive&&<g><line x1={x(minute(focus))} x2={x(minute(focus))} y1="10" y2={volumeBase}
    stroke="var(--text-secondary)" strokeDasharray="2 3"/><circle cx={x(minute(focus))} cy={y(focus.close)} r="3" fill="var(--text-primary)"/></g>}
  </svg>
  {!mini&&estimated&&<small>成交金額以 {period} 分鐘 K 線估算，按當日官方總額校準。</small>}
 </div>;
}
