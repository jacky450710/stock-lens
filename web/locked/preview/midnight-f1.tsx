import {useMemo,useId,useEffect,useState,useRef,lazy,Suspense} from 'react';
import {ArrowRight,Flag,ChevronDown} from 'lucide-react';
import {PremiumRaceCar} from './premium-race-car';
import {resolveCdpReference,resolveNextCdpReference,buildCdpResonance,hourlyIndicators,CDP_KEYS,type ResonanceZone} from '@/lib/cdp-resonance';
import {requestIntraday} from '@/lib/intraday-client-cache';
import {INTRADAY_SAFE_HOLD,intradayErrorMessage} from '@/lib/intraday-source-policy';
import {assertIntradayPublication,completedHourBars} from '@/lib/intraday-candles';
import {resolveStockData} from '@/lib/stock-resolved';
import {quoteTick} from '@/lib/price-format';
import {summarizeCdpHour} from '@/lib/cdp-hour-summary';
import {CdpHourSummaryCard} from '@/components/stock/cdp-hour-summary';
const ResonanceChart=lazy(()=>import('@/components/stock/resonance-chart'));
import {formatPrice} from '@/lib/price-format';
import {useChartWidth} from '@/components/stock/visuals/chart-frame';
export function MidnightF1({data:input,intraday,onIntraday,requestScope='public',active=true}:{data:any;intraday?:any;onIntraday?:(v:any)=>void;requestScope?:string;active?:boolean}){
 const data=useMemo(()=>resolveStockData(input),[input]);
 const [received,setReceived]=useState<any>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[open,setOpen]=useState(false),[chosen,setChosen]=useState<string|null>(null),[retry,setRetry]=useState(0);
 const [period,setPeriod]=useState<'next'|'current'>('next');
 const nextSession=period==='next';
 const currentReference=useMemo(()=>nextSession?null:resolveCdpReference(data),[data,nextSession]);
 const reference=useMemo(()=>nextSession?resolveNextCdpReference(data):currentReference,[data,nextSession,currentReference]);
 const symbol=String(data?.id||''),effectiveDate=data?.priceDataDate||data?.historySourceDate;
 const snapshot=[intraday,received].filter(value=>value?.symbol===symbol&&value.intervalMinutes===60)
  .sort((a,b)=>b.dataDate.localeCompare(a.dataDate)||completedHourBars(b).length-completedHourBars(a).length)[0]||null;
 useEffect(()=>{setOpen(false);setChosen(null);setReceived(null);setError('');setPeriod('next');},[symbol]);
 const lastRetry=useRef(0);
 useEffect(()=>{
  if(!symbol||!active)return;
  let live=true;
  const force=retry!==lastRetry.current;lastRetry.current=retry;
  const controller=new AbortController();
  const read=async()=>{
   setBusy(true);
   const show=(value:any)=>{
    if(!live||!completedHourBars(value).length)return;
    setReceived(value);
    onIntraday?.(value);
    setError('');
   };
   try{
    // Publish the local/R2 series before waiting for a longer provider history.
    let published:any;
    try{published=await requestIntraday(symbol,60,false,show,controller.signal,true);}catch{}
    if(!live)return;
    if(published)show(published);
    if(!force&&completedHourBars(published).length>=60)return;
    const value=await requestIntraday(symbol,60,force,show,controller.signal,false,true);
    show(value);
   }catch(e:any){if(live)setError(intradayErrorMessage(e));}
   finally{if(live)setBusy(false);}
  };
  // Start on decision-tab activation, independently of the technical chart.
  if(!snapshot||completedHourBars(snapshot).length<60||snapshot.stale||Date.now()-Date.parse(snapshot.fetchedAt||'')>300_000||force)void read();
  return()=>{live=false;controller.abort();};
 },[symbol,active,effectiveDate,requestScope,retry]);
 const model=useMemo(()=>buildCdpResonance(currentReference,snapshot),[currentReference,snapshot]);
 const chartModel=useMemo(()=>{
  if(model.bars.length||!snapshot||snapshot.symbol!==symbol)return model;
  try{assertIntradayPublication(snapshot);}catch{return model;}
  const bars=completedHourBars(snapshot);
  if(!bars.length||bars.at(-1).tradeDate===currentReference?.applicableTradeDate)return model;
  const ma=hourlyIndicators(bars).ma;
  return {...model,bars,ma,availableMa:Object.entries(ma).filter(([,v])=>typeof v.at(-1)==='number').map(([key])=>key),dataDate:bars.at(-1).tradeDate};
 },[model,currentReference,snapshot,symbol]);
 const view=useMemo(()=>{
  if(!reference)return null;
  const current=nextSession?reference.ohlc.close:data?.daily?.close??data?.quote?.price;
  if(!Number.isFinite(current))return null;
  const levels=reference.levels,span=levels.AH-levels.AL;
  const position=(p:number)=>span>0?Math.max(0,Math.min(100,(p-levels.AL)/span*100)):50;
  const names=['起跑','升溫','關鍵','續強','過熱'];
  const checkpoints=CDP_KEYS.map((key,i)=>({key,name:names[i],price:levels[key],position:position(levels[key]),
   state:Math.abs(current-levels[key])<quoteTick(current,symbol)/2?'碰到':
    current>levels[key]?(nextSession?'高於':'已越過'):(nextSession?'低於':'待觀察')}));
  const touch=checkpoints.find(p=>p.state==='碰到'),nextIndex=checkpoints.findIndex(p=>p.price>current);
  const priceLabel=nextSession?'收盤價':'目前股價';
  const distance=touch?`${priceLabel}接近 ${touch.key} ${formatPrice(touch.price,symbol)}。`:
   nextIndex===0?`${priceLabel}低於 AL。`:
   nextIndex<0?`${priceLabel}高於 AH。`:
   `${priceLabel}位於 ${checkpoints[nextIndex-1].key}～${checkpoints[nextIndex].key} 區間。`;
  const sentence=nextSession?distance:touch?`目前碰到 ${touch.key} ${formatPrice(touch.price,symbol)}，觀察是否站穩。`:
   nextIndex===0?'目前跌破 AL，觀察是否收復起跑關卡。':
   nextIndex<0?'目前突破 AH，觀察是否站穩。':
   `目前位於 ${checkpoints[nextIndex-1].key}～${checkpoints[nextIndex].key} 區間，下一關觀察${checkpoints[nextIndex].key==='CDP'?'收復':'突破'} ${checkpoints[nextIndex].key} ${formatPrice(checkpoints[nextIndex].price,symbol)}。`;
  return {current,priceLabel,marker:position(current),checkpoints,flat:span===0,sentence};
 },[reference,data?.daily?.close,data?.quote?.price,symbol,nextSession]);
 const zone=model.zones.find(z=>z.zoneId===chosen)||model.zones.slice().sort((a,b)=>Math.abs(a.anchorCdpPrice-(view?.current||0))-Math.abs(b.anchorCdpPrice-(view?.current||0)))[0]||null;
 function pickZone(z:ResonanceZone){setChosen(z.zoneId);setOpen(true);}
 const {ref,width}=useChartWidth(),trackId=useId();
 const simpleSummary=useMemo(()=>summarizeCdpHour(reference,snapshot,view?.current??null,new Date(),nextSession),
  [reference,snapshot,view?.current,nextSession]);
 const controls=<div className="f1-basis-controls" role="group" aria-label="CDP 五關價適用時段">
  {([['next','明日五關價'],['current','當日五關價']] as const).map(([key,label])=><button key={key} type="button"
   aria-pressed={period===key} onClick={()=>{setPeriod(key);setChosen(null);setOpen(false);}}>{label}</button>)}
 </div>;
 if(!view)return <div className="visual-body">{controls}<p className="visual-empty">{nextSession?'尚未取得有效的已收盤日 K。':'前一有效交易日資料不足，暫不建立正式五關。'}</p>
  <CdpHourSummaryCard model={simpleSummary} loading={busy} nextSession={nextSession}/>
 </div>;
 const observe=view.checkpoints.slice().sort((a,b)=>Math.abs(a.price-view.current)-Math.abs(b.price-view.current))[0];
 const position=(price:number)=>view.flat?50:Math.max(0,Math.min(100,(price-reference!.levels.AL)/(reference!.levels.AH-reference!.levels.AL)*100));
 const support=model.zones.filter(z=>z.upperBound<view.current).at(-1),resistance=model.zones.find(z=>z.lowerBound>view.current),testing=model.zones.find(z=>z.lowerBound<=view.current&&z.upperBound>=view.current);
 const x=(position:number)=>24+(width-48)*position/100;
 const carCentre=Math.max(96,Math.min(width-96,x(view.marker)));
 return <div className="visual-body midnight-f1-body">
  {controls}
  <p className="visual-note">CDP 基準 {reference!.sourceTradeDate} · {nextSession?'適用下一交易日（明日關鍵價位）':`適用 ${currentReference?.applicableTradeDate}`}{view.flat?' · 五價位重合':''}</p>
  <div className="midnight-race-header"><div><span>{view.priceLabel}</span><b>{formatPrice(view.current,data.id)}</b></div><div><span>觀察關卡</span><strong>{observe.key} <ArrowRight size={14}/></strong></div></div>
  <div className="midnight-f1-course" ref={ref} role="img" aria-label={`${view.priceLabel} ${formatPrice(view.current,data.id)} · ${view.sentence}`}>
   <svg className="midnight-racetrack" viewBox={`0 0 ${width} 140`} aria-hidden="true">
    <defs><linearGradient id={trackId}><stop offset="0" className="race-gradient-low"/><stop offset="50%" className="race-gradient-mid"/><stop offset="100%" className="race-gradient-high"/></linearGradient></defs>
    <ellipse cx={carCentre} cy="86" rx="94" ry="13" className="race-car-aura"/>
    <path className="race-speed-line" d={`M${carCentre-122} 66h47m-37 8h24m-20 8h38`}/>
    <line x1="24" x2={width-24} y1="110" y2="110" className="race-track-shadow"/>
    <line x1="24" x2={width-24} y1="110" y2="110" stroke={`url(#${trackId})`} className="race-track-colour"/>
    <line x1="24" x2={width-24} y1="110" y2="110" className="race-lane"/>
    {model.zones.map(z=><rect key={z.zoneId} data-f1-resonance={z.zoneId} x={x(position(z.lowerBound))} y="98" width={Math.max(3,x(position(z.upperBound))-x(position(z.lowerBound)))} height="24" rx="5" className="f1-resonance-band"/>)}
    {view.checkpoints.map((p,i)=><g key={p.key} data-checkpoint={p.key} data-price={p.price} data-position={p.position} className={'race-node race-node-'+i+(p.key===observe.key?' observed':'')}><circle cx={x(p.position)} cy="110" r={p.key===observe.key?10:7}/><circle className="race-node-core" cx={x(p.position)} cy="110" r="3"/></g>)}
    <g className="f1-current" data-price={view.current} data-position={view.marker} data-x={x(view.marker)}><line x1={carCentre} x2={x(view.marker)} y1="93" y2="99"/><PremiumRaceCar x={carCentre-94} y={28}/></g>
   </svg>
   <div className="f1-checkpoint-labels">{view.checkpoints.map(p=><div key={p.key} className={p.key===observe.key?'observed-label':''}><b>{p.key}</b><span>{p.name}</span><strong>{formatPrice(p.price,data.id)}</strong><small>{p.state}</small></div>)}</div>
  </div>
  <p className="f1-current-state"><Flag size={18}/><span>{view.sentence}</span></p>
  <CdpHourSummaryCard model={simpleSummary} loading={busy} nextSession={nextSession}/>
  {snapshot?.stale&&simpleSummary.hourDate&&<p className="visual-note">沿用 {simpleSummary.hourDate} 的 60 分 K，更新待確認。</p>}
  <div className="f1-resonance-summary" aria-label={nextSession?'60 分詳圖控制':'60 分智慧共振摘要'}>
   {!nextSession&&<>
    <p>{INTRADAY_SAFE_HOLD&&!model.bars.length?'資料來源暫不可用':busy&&!snapshot?'正在讀取可信 60 分資料…':error||model.reason}</p>
    <div>{[[support,'下方共振支撐'],[resistance,'上方共振壓力'],[testing,'區域測試中']].filter(([z])=>!!z).map(([item,label])=>{
     const z=item as ResonanceZone;
     return <button key={label as string} onClick={()=>pickZone(z)}><span>{label as string} · {z.strength}</span>
      <b>{z.anchorMa?z.anchorMa+' 主軸｜':''}{z.anchorCdpLevel} × {z.evidence.some(e=>e.group==='pivot')?'已確認轉折':z.anchorMa||'轉折'}</b>
      <strong>{formatPrice(z.lowerBound,symbol)}～{formatPrice(z.upperBound,symbol)}</strong><small>{z.direction} · {z.lifecycleStatus}</small>
     </button>;
    })}</div>
    <p>{model.stage.label} · {model.stage.reason}</p>
   </>}
   {error&&nextSession&&<p>{error}</p>}
   <button disabled={!chartModel.bars.length} aria-expanded={open} onClick={()=>setOpen(v=>!v)}>
    {open?'收合':'展開'} {nextSession?'60 分走勢詳圖':'60 分共振詳圖'}
   </button>
   {!INTRADAY_SAFE_HOLD&&<button disabled={busy} onClick={()=>setRetry(n=>n+1)}>重新讀取 60 分資料</button>}
  </div>
  {open&&<Suspense fallback={<p role="status">正在載入互動詳圖…</p>}><ResonanceChart model={chartModel} zone={zone} onPick={pickZone} currentPrice={view.current}/></Suspense>}
  <details className="premium-details premium-race-details"><summary>查看詳細說明 <ChevronDown size={16}/></summary><p>位置依真實五價位比例顯示。「碰到、站穩、收復、突破、跌破」為觀察條件，不代表交易建議。</p></details>
 </div>;
}
