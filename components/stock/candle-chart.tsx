'use client';
import {useState,useRef,useEffect,useMemo,useId} from 'react';
import {formatPrice,formatVolume} from '@/lib/price-format';
import {chartTimeLabel} from '@/lib/intraday-candles';
import {resetViewport,zoomViewport,panViewport,viewportBarIndex,type ChartViewport} from '@/lib/chart-viewport';
export function CandleChart({data,count,hoverIndex,onHover}:{data:any;count:number;hoverIndex:number|null;onHover:(n:number|null)=>void}){
 const clipId=useId().replaceAll(':',''),bars=data.bars,a=data.analysis,total=bars.length,container=useRef<HTMLDivElement>(null),[width,setWidth]=useState(340),[view,setView]=useState(()=>resetViewport(total,count));
 const pointers=useRef(new Map<number,{x:number;y:number}>()),gesture=useRef<{view:ChartViewport;x:number;y:number;distance:number;center:number;dragged:boolean}|null>(null),lastTap=useRef({time:0,x:0,y:0});
 useEffect(()=>{setView(resetViewport(total,count));onHover(null);pointers.current.clear();gesture.current=null;},[data.id,count,total,bars.at(-1)?.date]);
 useEffect(()=>{const node=container.current;if(!node)return;const r=new ResizeObserver(([e])=>setWidth(Math.max(250,e.contentRect.width)));r.observe(node);return()=>r.disconnect();},[]);
 const visible=useMemo(()=>bars.slice(view.start,view.start+view.count),[bars,view]);
 if(!visible.length)return null;
 const low=Math.min(...visible.map((b:any)=>b.low)),high=Math.max(...visible.map((b:any)=>b.high)),padding=Math.max((high-low)*.08,high*.002),lo=low-padding,hi=high+padding;
 const left=8,right=width-66,plotWidth=right-left,x=(i:number)=>left+plotWidth*(i+.5)/visible.length,y=(n:number)=>20+(hi-n)/(hi-lo)*158,zero=225,maxV=Math.max(1,...visible.map((b:any)=>b.volume));
 const chosenIndex=hoverIndex!==null&&hoverIndex>=view.start&&hoverIndex<view.start+view.count?hoverIndex:view.start+view.count-1,chosen=bars[chosenIndex];
 const apply=(next:ChartViewport)=>{setView(next);onHover(next.start+next.count-1);};
 const point=(clientX:number)=>{const rect=container.current!.getBoundingClientRect();return Math.max(0,Math.min(1,(clientX-rect.left-left)/plotWidth));};
 const endPointer=(e:React.PointerEvent)=>{if(e.type==='pointercancel'){pointers.current.clear();gesture.current=null;return;}const g=gesture.current,wasPinch=pointers.current.size>1;pointers.current.delete(e.pointerId);if(pointers.current.size){gesture.current=null;return;}
  if(g&&!g.dragged&&!wasPinch&&e.type==='pointerup'){const t=Date.now();if(t-lastTap.current.time<320&&Math.hypot(e.clientX-lastTap.current.x,e.clientY-lastTap.current.y)<24){apply(resetViewport(total,count));lastTap.current={time:0,x:0,y:0};}else{onHover(viewportBarIndex(view,point(e.clientX)));lastTap.current={time:t,x:e.clientX,y:e.clientY};}}
  gesture.current=null;
 };
 const path=(key:string)=>{let s='',drawing=false;for(let i=0;i<visible.length;i++){const v=a?.[key]?.[view.start+i];if(typeof v!=='number'){drawing=false;continue;}s+=(drawing?' L':' M')+x(i)+','+y(v);drawing=true;}return s;};
 return <div className="candle-interactive">
 <div className="chart-viewport-tools" role="group" aria-label="K 線顯示範圍"><button aria-label="縮小 K 線" onClick={()=>apply(zoomViewport(view,total,.8))}>−</button><button onClick={()=>apply(resetViewport(total,count))}>重設</button><button aria-label="放大 K 線" onClick={()=>apply(zoomViewport(view,total,1.25))}>＋</button><span>{view.count} 根 / {total} 根</span></div>
 <div className="ohlc candle-tooltip" role="status" aria-live="off"><span>{chartTimeLabel(chosen.date)}{chosen.provisional?' · 盤中暫估':''}{chosen.completeness==='partial'?' · 部分分時資料':''}</span>{[['開',chosen.open],['高',chosen.high],['低',chosen.low],['收',chosen.close]].map(([label,v])=><span key={label as string}>{label} <b>{formatPrice(v,data.id)}</b></span>)}<span>量 <b>{formatVolume(chosen.volume/1000)} 張</b></span></div>
 <div ref={container} className="price-chart-scroll candle-gesture-surface" data-viewport-start={view.start} data-viewport-count={view.count} tabIndex={0} role="application" aria-label="K 線圖：雙指縮放、水平拖曳歷史、輕點查價、雙擊重設；上下滑動捲動頁面" onDoubleClick={()=>apply(resetViewport(total,count))}
 onKeyDown={e=>{if(['ArrowLeft','ArrowRight','+','-','Home'].includes(e.key)){e.preventDefault();if(e.key==='Home')apply(resetViewport(total,count));else if(e.key==='+'||e.key==='-')apply(zoomViewport(view,total,e.key==='+'?1.25:.8));else{const next=Math.max(0,Math.min(total-1,chosenIndex+(e.key==='ArrowRight'?1:-1)));if(next<view.start||next>=view.start+view.count)apply(panViewport(view,total,e.key==='ArrowRight'?-plotWidth/view.count:plotWidth/view.count,plotWidth));onHover(next);}}}}
 onPointerDown={e=>{if(e.button!==0)return;pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY});const p=[...pointers.current.values()];if(p.length===2){gesture.current={view,x:p[0].x,y:p[0].y,distance:Math.hypot(p[1].x-p[0].x,p[1].y-p[0].y),center:point((p[0].x+p[1].x)/2),dragged:true};e.currentTarget.setPointerCapture(e.pointerId);}else gesture.current={view,x:e.clientX,y:e.clientY,distance:0,center:point(e.clientX),dragged:false};}}
 onPointerMove={e=>{if(!pointers.current.has(e.pointerId)){if(e.pointerType==='mouse')onHover(viewportBarIndex(view,point(e.clientX)));return;}pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY});const g=gesture.current,p=[...pointers.current.values()];if(!g)return;
 if(p.length===2&&g.distance>0){e.preventDefault();const distance=Math.hypot(p[1].x-p[0].x,p[1].y-p[0].y),zoomed=zoomViewport(g.view,total,distance/g.distance,g.center);apply(zoomed);g.dragged=true;}
 else if(p.length===1){const dx=e.clientX-g.x,dy=e.clientY-g.y;if(Math.abs(dy)>Math.abs(dx)&&!g.dragged)return;if(Math.abs(dx)>7){e.preventDefault();g.dragged=true;e.currentTarget.setPointerCapture(e.pointerId);apply(panViewport(g.view,total,dx,plotWidth));}}}}
 onPointerUp={endPointer} onPointerCancel={endPointer} onLostPointerCapture={e=>{pointers.current.delete(e.pointerId);if(!pointers.current.size)gesture.current=null;}} onPointerLeave={e=>{if(e.pointerType==='mouse'&&!pointers.current.size)onHover(null);}}>
 <svg viewBox={`0 0 ${width} 260`} role="img" aria-label={(a?.modeLabel||'K 線')+'、均線與成交量'} className="candles">
 {[0,1,2,3].map(i=>{const price=lo+(hi-lo)*i/3;return <g key={i}><line x1={left} x2={right} y1={y(price)} y2={y(price)} className="candle-grid"/><text x={right+5} y={y(price)+5} className="candle-axis">{formatPrice(price,data.id)}</text></g>;})}
 <defs><clipPath id={clipId}><rect x={left} y={10} width={plotWidth} height={220}/></clipPath></defs><g clipPath={'url(#'+clipId+')'}>
 {visible.map((b:any,i:number)=>{const color=b.close>=b.open?'var(--candle-up)':'var(--candle-down)',bodyWidth=Math.max(1,plotWidth/visible.length*.65);return <g key={b.date}><line x1={x(i)} x2={x(i)} y1={y(b.high)} y2={y(b.low)} stroke={color}/><rect x={x(i)-bodyWidth/2} y={Math.min(y(b.open),y(b.close))} width={bodyWidth} height={Math.max(1,Math.abs(y(b.open)-y(b.close)))} fill={color}/><rect x={x(i)-bodyWidth/2} y={zero-b.volume/maxV*35} width={bodyWidth} height={b.volume/maxV*35} fill={color} opacity=".55"/></g>;})}
 {['m5','m10','m20','m60'].map((key,i)=><path key={key} d={path(key)} fill="none" stroke={['var(--mm-amber)','var(--mm-blue)','var(--mm-mint)','var(--candle-ma60)'][i]} strokeWidth="1.4"/>)}
 {a?.formations?.selected&&<line x1={left} x2={right} y1={y(a.formations.selected.neck)} y2={y(a.formations.selected.neck)} stroke="var(--mm-amber)" strokeDasharray="6 5"/>}
 {(a?.deductions?.rows||[]).map((r:any,j:number)=>{const index=bars.findIndex((b:any)=>b.date===r.dropDate)-view.start;if(index<0||index>=visible.length)return null;const px=x(index),py=Math.min(181,y(visible[index].low)+14);return <g key={r.period}><path d={`M${px-4},${py+7} L${px},${py} L${px+4},${py+7} Z`} fill={['var(--mm-amber)','var(--mm-blue)','var(--mm-mint)','var(--candle-ma60)'][j%4]}/></g>;})}
 </g><line x1={x(chosenIndex-view.start)} x2={x(chosenIndex-view.start)} y1="15" y2="228" stroke="var(--mm-secondary)" strokeDasharray="3 4"/>
 <text x={left} y="252" className="candle-axis">{chartTimeLabel(visible[0].date)}</text><text x={right} y="252" textAnchor="end" className="candle-axis">{chartTimeLabel(visible.at(-1).date)}</text>
 </svg></div>{a?.formations?.selected&&<p className="touch-chart-hint">{a.formations.selected.type} 型頸線 {formatPrice(a.formations.selected.neck,data.id)} · {a.formations.selected.confirmed?'已確認':'候選'}</p>}{a?.deductions?.rows?.length>0&&<p className="touch-chart-hint">彩色箭頭：均線下一根扣抵位置；完整明細可展開查看。</p>}<p className="touch-chart-hint">雙指縮放 · 水平拖曳 · 輕點查價 · 雙擊重設</p></div>;
}
