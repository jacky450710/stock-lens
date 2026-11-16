'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {ChartErrorBoundary} from './chart-error-boundary';
import {shortStarTrail,starTrailColor} from '@/lib/star-map-trails';
import {useRotationMotion} from './use-rotation-motion';
import {selectStockPool} from '@/lib/market-session';
import {createPortal} from 'react-dom';
import {Pause,Play,ChevronLeft,ChevronRight,RotateCcw,X} from 'lucide-react';
import {playbackLayout,rotationCohort,rotationLabel,rotationDomains} from '@/lib/rotation-playback-layout';
import {playableRotationFrames,type TodaySnapshot,type TodayStock} from '@/lib/today-dashboard-model';
import {useChartWidth} from './visuals/chart-frame';
const money=(n:number)=>n===0?'0億':`${n>0?'+':'-'}${Math.abs(n)<1e6?'<0.01':(Math.abs(n)/1e8).toFixed(Math.abs(n)>=1e10?0:Math.abs(n)>=1e8?1:2)}億`;
const definitions=[['流出放緩','觀望','流出但放緩'],['加速流入','漲潮','加速流入'],['加速流出','退潮','加速流出'],['流入放緩','輪動','流入但放緩']] as const;
function SectorRotationPlaybackContent({snapshot,onClose,initialSector,loading=false,stocks=[],onPick,stockMode=false}:{snapshot:TodaySnapshot;onClose:()=>void;initialSector?:string;loading?:boolean;stocks?:TodayStock[];onPick?:(symbol:string)=>void;stockMode?:boolean}){
 const [period,setPeriod]=useState<1|5>(5);
 const liveFrames=useMemo(()=>playableRotationFrames(snapshot.sectors,snapshot.calendar,period),[snapshot,period]);
 const first=0;
 const [cursorDate,setCursorDate]=useState<string|null>(null),[playing,setPlaying]=useState(false),[speed,setSpeed]=useState(1),[mode,setMode]=useState<'popular'|'all'>('popular'),[selected,setSelected]=useState(initialSector||''),[trail,setTrail]=useState(false),[peers,setPeers]=useState(false),[single,setSingle]=useState(!!initialSector&&!stockMode);
 const frozenFrames=useRef(liveFrames);if(!playing)frozenFrames.current=liveFrames;const frames=playing?frozenFrames.current:liveFrames;
 const pinned=frames.findIndex(f=>f.date===cursorDate),index=pinned>=0?pinned:Math.max(0,frames.length-1);
 function setIndex(value:number){const safe=Number.isFinite(value)?Math.max(0,Math.min(frames.length-1,Math.trunc(value))):0;setCursorDate(frames[safe]?.date||null);}
 const close=useRef<HTMLButtonElement>(null),{ref,width}=useChartWidth();
 const cohort=useMemo(()=>rotationCohort(frames,10),[frames]),allNames=useMemo(()=>snapshot.sectors.map(s=>s.name).sort((a,b)=>a.localeCompare(b,'zh-TW')),[snapshot]);
 const frame=frames[index],visibleNames=stockMode?(peers?allNames:[initialSector||selected]):single?[selected]:mode==='all'?allNames:cohort;
 const visibleKey=visibleNames.join('\n');
 const scales=useMemo(()=>rotationDomains(frames,stockMode?allNames:selected?[...visibleNames,selected]:visibleNames),[frames,visibleKey,selected,stockMode,allNames]);
 const placed=useMemo(()=>playbackLayout((frame?.nodes||[]).filter(n=>visibleNames.includes(n.name)||n.name===selected),Math.max(280,width),scales,mode==='all'),[frame,visibleKey,selected,width,scales,mode]);
 const animated=useRotationMotion(placed.nodes,playing?1600/speed:650,playing);
 const trailFrames=useMemo(()=>frames.slice(Math.max(0,index-2),index+1).map(f=>playbackLayout(f.nodes.filter(n=>visibleNames.includes(n.name)||n.name===selected),Math.max(280,width),scales,mode==='all')),[frames,index,visibleKey,selected,width,scales,mode]);
 const trailNames=(trail||playing)?(selected?[selected]:visibleNames):[];
 const ordered=[...(frame?.nodes||[])].sort((a,b)=>b.netAmount-a.netAmount),buy=ordered.find(n=>n.netAmount>0),sell=[...ordered].reverse().find(n=>n.netAmount<0),active=frame?.nodes.find(n=>n.name===selected);
 useEffect(()=>{const previous=document.activeElement as HTMLElement|null,overflow=document.body.style.overflow;document.body.style.overflow='hidden';close.current?.focus();const hidden=()=>{if(document.hidden)setPlaying(false);};document.addEventListener('visibilitychange',hidden);return()=>{document.body.style.overflow=overflow;document.removeEventListener('visibilitychange',hidden);previous?.focus();};},[]);
 useEffect(()=>{if(!playing)return;if(frames.length<2||index>=frames.length-1){setPlaying(false);return;}const next=frames[index+1];if(!next){setPlaying(false);return;}const timer=setTimeout(()=>setCursorDate(next.date),1600/speed);return()=>clearTimeout(timer);},[playing,speed,frames,index]);
 function selectSector(name:string){setSelected(name);setTrail(index<frames.length-1);setPlaying(false);}
 if(typeof document==='undefined')return null;
 return createPortal(<div className="td-replay-overlay" role="dialog" aria-modal="true" aria-label={stockMode?'個股資金軌跡回放':'板塊資金輪動回放'} onKeyDown={e=>{if(e.key==='Escape')onClose();if(e.key==='Tab'){const items=e.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]),input,select');const first=items[0],last=items[items.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}}}>
  <div className="td-replay-shell">
   <header><h2>{stockMode?'個股資金軌跡回放':'板塊資金輪動回放'}</h2><button ref={close} onClick={onClose} aria-label="關閉輪動回放"><X/></button></header>
   <div className="td-replay-toolbar">{stockMode?<><b>{initialSector}</b><button className="trajectory-toggle" aria-pressed={peers} onClick={()=>setPeers(v=>!v)}>同族群 {peers?'開':'關'}</button></>:<><div className="td-segments"><button aria-pressed={mode==='popular'} onClick={()=>{setSingle(false);setMode('popular');}}>熱門 {cohort.length||'整理中'}</button><button aria-pressed={mode==='all'} onClick={()=>{setSingle(false);setMode('all');}}>全部 {allNames.length}</button></div><select className="td-sector-picker" aria-label="選擇板塊" value={selected} onChange={e=>selectSector(e.target.value)}><option value="">選擇板塊</option>{allNames.map(name=><option key={name} value={name}>{name}</option>)}</select></>}</div>
   <button className="trajectory-toggle" aria-pressed={trail} onClick={()=>setTrail(v=>!v)}>軌跡 {trail?'開':'關'}</button><div ref={ref} className="td-rotation-chart" style={{height:placed.height}}>
    <div className="td-axis td-axis-x"/><div className="td-axis td-axis-y"/>
    {definitions.map(([id,label,hint],i)=><div className={'td-quadrant td-q'+i} key={id}><b><i data-q={id}/>{label}</b><small>{hint}</small></div>)}
    <span className="td-x-left">← 資金流出（億）</span><span className="td-x-right">資金流入（億）→</span><span className="td-y-label">資金動能 ↑</span>
    <svg className="rotation-trails" width="100%" height="100%" opacity="0.35" aria-label="最近三日資金短軌跡">{trailNames.map(name=>{const raw=trailFrames.flatMap((f,i)=>i===trailFrames.length-1?animated.filter(n=>n.name===name):f.nodes.filter(n=>n.name===name)),points=shortStarTrail(raw,Math.min(100,width*.28)),color=starTrailColor(animated.find(n=>n.name===name)?.quadrant||'');return <g key={name}><defs><linearGradient id={"trail-"+encodeURIComponent(name)} gradientUnits="userSpaceOnUse" x1={points[0]?.px} y1={points[0]?.py} x2={points.at(-1)?.px} y2={points.at(-1)?.py}><stop stopColor={color} stopOpacity=".05"/><stop offset="1" stopColor={color} stopOpacity=".9"/></linearGradient></defs><polyline points={points.map(p=>`${p.px},${p.py}`).join(' ')} fill="none" stroke={`url(#trail-${encodeURIComponent(name)})`} strokeWidth="1.25" opacity={selected?1:.45}/>{points.slice(0,-1).map((p,i)=><circle key={i} cx={p.px} cy={p.py} r={4+i*1.5} fill={color} opacity={.12+i*.14}/>)}</g>;})}</svg>
    {animated.map(n=><button className={'td-bubble '+(selected===n.name?'is-selected':'')+(stockMode&&n.name!==initialSector?' is-peer':'')} data-q={n.quadrant} data-density={n.diameter<28?'micro':n.diameter<48?'compact':'normal'} key={n.id} data-sector-id={n.id} title={`${n.name} ${money(n.netAmount)}`} aria-label={`${n.name} ${money(n.netAmount)} ${n.complete?'資料完整':'部分資料'}`} onClick={()=>selectSector(n.name)} style={{transform:`translate3d(${n.px}px, ${n.py}px, 0) translate(-50%, -50%)`,width:n.diameter,height:n.diameter,zIndex:selected===n.name?250:150-Math.round(n.diameter)}}><b>{rotationLabel(n.name)}</b><span>{money(n.netAmount)}</span></button>)}
    {!placed.nodes.length&&<p className="td-replay-empty">{loading?'正在整理最近可回放的盤後資料…':'歷史來源更新後即可回放，已保留最近可核對的市場資料。'}</p>}
   </div>
   <p className="td-replay-caption" role="status">{loading?'完整板塊法人資料載入中，數量會持續更新。 ':''}{mode==='popular'?'依回放期間資金規模鎖定 10 個板塊，使用連續座標追蹤。':'顯示全部板塊；大圓在下、小圓在上，點選可查看完整名稱與金額。'} X：{period===5?'近 5 日':'當日'}法人淨額估算 · Y：淨額變化。氣泡依資金規模縮放，以固定尺規映射並平滑移動；軌跡顯示最近三日。</p>
   <div className="td-playback-controls">
    <div className="td-replay-date"><b>{frame?.date?frame.date.slice(5).replace('-','/'):'尚無歷史日期'} <small>{frame?.date?new Date(frame.date+'T00:00:00Z').toLocaleDateString('zh-TW',{weekday:'short',timeZone:'UTC'}):''}</small></b><select aria-label="回放統計期間" className="td-period-picker" value={period} onChange={e=>{setPeriod(Number(e.target.value) as 1|5);setCursorDate(null);setPlaying(false);}}><option value="5">近 5 日買賣超</option><option value="1">當日買賣超</option></select></div>
    <div className="td-replay-leaders" aria-live={playing?'off':'polite'}><div><small>買最多</small><b className="td-up">{buy?`${buy.name} ${money(buy.netAmount)}`:ordered.length?'本日無淨買超板塊':'正在整理盤後摘要'}</b></div><div><small>賣最多</small><b className="td-down">{sell?`${sell.name} ${money(sell.netAmount)}`:ordered.length?'本日無淨賣超板塊':'正在整理盤後摘要'}</b></div></div>
    <input aria-label="回放交易日" type="range" min={0} max={Math.max(0,frames.length-1)} value={index} onChange={e=>{setPlaying(false);setTrail(Number(e.target.value)<frames.length-1);setIndex(Number(e.target.value));}}/><div className="td-timeline-labels"><span>{frames[0]?.date}</span><span>{frames.at(-1)?.date}</span></div>
    <div className="td-controls-buttons"><button onClick={()=>{setPlaying(false);setIndex(index-1);}} disabled={!index||!frames.length} aria-label="上一交易日"><ChevronLeft/></button><button className="td-play" onClick={()=>{if(frames.length<2)return;if(!playing&&index>=frames.length-1)setIndex(0);setPlaying(p=>!p);}} disabled={frames.length<2} aria-label={playing?'暫停回放':'播放回放'}>{playing?<Pause/>:<Play/>}</button><button onClick={()=>{setPlaying(false);setIndex(index+1);}} disabled={!frames.length||index>=frames.length-1} aria-label="下一交易日"><ChevronRight/></button><button onClick={()=>{setIndex(first);setPlaying(frames.length>1);}} aria-label="重新播放"><RotateCcw/></button><div className="td-speed">{[1,2].map(n=><button key={n} aria-pressed={speed===n} onClick={()=>setSpeed(n)}>{n}x</button>)}</div></div>
   </div>
   {selected&&!stockMode&&<section className="td-card td-selected-sector"><h3>{selected}</h3><p>{active?`${frame.date} ${money(active.netAmount)} · ${active.complete?'資料完整':'部分成分股資料'}`:'此板塊仍在核對歷史紀錄。'}</p><div className="td-member-details">{snapshot.sectors.find(s=>s.name===selected)?.members.map(m=>{const quote=snapshot.quotes.find(q=>q.symbol===m.symbol&&q.market===m.market),dates=snapshot.calendar.filter(d=>d<=String(frame?.date)).slice(-period),days=stocks.find(s=>s.symbol===m.symbol&&s.market===m.market)?.days.filter(d=>dates.includes(d.date))||[],amount=quote?.close&&days.length===period?days.reduce((n,d)=>n+d.total,0)*quote.close:null;return <button className="rotation-member" onClick={()=>{selectStockPool(snapshot.sectors.find(s=>s.name===selected)?.members.map(m=>m.symbol)||[],selected);onClose();onPick?.(m.symbol);}} key={m.market+m.symbol}><span><b>{quote?.name||m.symbol}</b><small>{m.symbol} · {quote?.close?`${quote.close} 元`:'報價待更新'}</small></span><strong className={amount!==null&&amount<0?'td-down':'td-up'}>{amount===null?'紀錄續讀中':money(amount)}</strong></button>;})}</div></section>}
   <details className="td-all-sectors"><summary>板塊明細 · {snapshot.sectors.length} 個</summary><div className="td-all-sector-list">{allNames.map(name=>{const node=frame?.nodes.find(n=>n.name===name);return <button key={name} aria-pressed={selected===name} onClick={()=>selectSector(name)}><span>{name}</span><b className={(node?.netAmount||0)>=0?'td-up':'td-down'}>{node?money(node.netAmount):'資料不足'}</b></button>;})}</div></details>
   <p className="td-replay-caption">金額以最新收盤價估算，非實際成交資金。部分資料保留覆蓋率；缺日不填零。</p>
  </div>
 </div>,document.body);
}

export function SectorRotationPlayback(props:React.ComponentProps<typeof SectorRotationPlaybackContent>){return <ChartErrorBoundary label="板塊輪動回放" onClose={props.onClose}><SectorRotationPlaybackContent {...props}/></ChartErrorBoundary>;}
