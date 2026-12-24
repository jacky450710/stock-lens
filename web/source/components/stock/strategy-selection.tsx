'use client';
import {memo,useEffect,useCallback,useId,useMemo,useRef,useState} from 'react';
import {ChevronDown} from 'lucide-react';
import {useMarketSession} from '@/lib/market-session';
import type {DecisionAssessment,ScoreTarget} from '@/lib/decision-score-client';
import {minuteFilterStatus,minutePeriods,scoreWithinRanges,useStrategyScan,type MinuteFrame,type MinutePeriod,type ScoreRange} from '@/lib/strategy-minute-screen';
import {missingScoreNotice,scanMessage,suggestRelaxation} from '@/lib/screen-feedback';
import {smartConditions,type Condition, type smartStockFacts} from '@/lib/smart-stock-screen';
import type {TodayQuote,TodaySnapshot} from '@/lib/today-dashboard-model';
import {passesResultQuoteFilters,resultStockKey,screenResultIndustry} from '@/lib/screen-result-filters';
import {ScreenIndustryStrip,ScreenQuoteFilters,useScreenIndustry,useScreenResultFilters} from './screen-result-filters';
import {normalize} from '@/lib/catalog';
import {chineseStockName} from '@/lib/stock-display';
import {formatPrice} from '@/lib/price-format';
import {stockIdentity} from '@/lib/stock-universe';
import {openTechnicalStock} from './stock-detail-tabs';
import {DecisionScoreBadge} from './decision-score-badge';
import './strategy-selection.css';

type SignatureCondition='burger'|'threeRatesUp'|'relativeStrength'|'cashFountain';
export const signatureConditions:SignatureCondition[]=['burger','threeRatesUp','relativeStrength','cashFountain'];
type Fact=ReturnType<typeof smartStockFacts>[number];
type StrategyFilter='short'|'long'|SignatureCondition;
type Overlay='foreignBuy'|'trustBuy'|'together'|'dailyMA';
const overlays:readonly [Overlay,string,readonly Condition[]][]=[
 ['foreignBuy','外資連買',['foreignBuy']],
 ['trustBuy','投信連買',['trustBuy']],
 ['together','土洋同買',['together']],
 ['dailyMA','日 K 站上 MA5／MA10／MA20',['ma5','ma10','ma20']],
];
const scoreBands=[['90+',90,100],['80–89',80,89],['70–79',70,79],['<70',0,69]] as const;
type ScoreBand=typeof scoreBands[number][0];
type StrategyOrder='default'|'high'|'low';
const shortStrategies:Condition[]=['burger','relativeStrength'];
const longStrategies:Condition[]=['threeRatesUp','cashFountain'];
const strategyIcons:Record<SignatureCondition,string>={burger:'🍔',threeRatesUp:'🔥',relativeStrength:'🚀',cashFountain:'💰'};
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const number=(value:unknown,suffix='',signed=false)=>finite(value)?`${signed&&value>0?'+':''}${value.toLocaleString('zh-TW',{minimumFractionDigits:2,maximumFractionDigits:2})}${suffix}`:'—';
const label=(key:Condition)=>smartConditions.find(row=>row[0]===key)?.[1]||'';
const strategyOptions:readonly [StrategyFilter,string][]=[
 ['short','短線動能'],['long','中長線體質'],...signatureConditions.map(key=>[key,label(key)] as [SignatureCondition,string]),
];
const rulesFor=(filter:StrategyFilter)=>filter==='short'?shortStrategies:filter==='long'?longStrategies:[filter];
const scoreRanges=(bands:ScoreBand[]):ScoreRange[]=>scoreBands.filter(([band])=>bands.includes(band)).map(([,min,max])=>[min,max]);
function toggle<T extends string|number>(values:T[],value:T){
 return values.includes(value)?values.filter(entry=>entry!==value):[...values,value];
}
export function matchesScoreBand(value:number|undefined,bands:ScoreBand[]){
 return scoreWithinRanges(value,scoreRanges(bands));
}
function compareScores(a:number|undefined,b:number|undefined,order:StrategyOrder){
 if(order==='default'||a===b)return 0;
 if(a===undefined)return 1;
 if(b===undefined)return -1;
 return order==='high'?b-a:a-b;
}
export function selectStrategyRows(facts:Fact[],market:string,strategies:StrategyFilter[],query='',activeOverlays:Overlay[]=[]){
 const requiredStrategies=strategies.map(rulesFor);
 const required=overlays.filter(([key])=>activeOverlays.includes(key)).flatMap(([, ,conditions])=>conditions);
 const search=normalize(query||'');
 return (Array.isArray(facts)?facts:[]).filter(row=>row?.truth&&typeof row.symbol==='string'&&(market==='all'||row.market===market)&&requiredStrategies.every(group=>group.some(key=>row.truth[key]===true))&&
  required.every(key=>row.truth[key]===true)&&
  (!search||normalize(row.symbol+chineseStockName(row.symbol,row.name)).includes(search)))
  .sort((a,b)=>signatureConditions.filter(key=>b.truth[key]).length-signatureConditions.filter(key=>a.truth[key]).length||a.symbol.localeCompare(b.symbol));
}
/** Presentation uses only the existing screener facts. No per-symbol reads or alternate strategy formulas. */
export function strategyCardCopy(row:Fact){
 const m=row.metrics,financial=m?.financial,core:string[]=[],risks:string[]=[],observations:string[]=[];
 const active=signatureConditions.filter(key=>row.truth[key]===true);
 if(active.includes('burger')){
  core.push('15m × 60m 均線共振'+(row.truth.volume===true?'，量能放大':''));
  observations.push('觀察 5 日／20 日均線支撐與法人籌碼延續性');
 }
 if(active.includes('relativeStrength')){
  core.push('均線位階與大盤相對強度符合條件');
  observations.push('觀察大盤與個股均線位階的相對變化');
 }
 if(active.includes('threeRatesUp')){
  core.push('近季毛利／營益／淨利率同升'+(finite(m?.yoy)?`，月營收年增 ${number(m.yoy,'%',true)}`:''));
  observations.push('觀察月營收年增與毛利率能否續守');
 }
 if(active.includes('cashFountain')){
  const history=Array.isArray(m?.cashFlow?.history)?m.cashFlow.history.filter(entry=>finite(entry?.perShare)).slice(-3):[];
  core.push('每股自由現金流成長'+(history.length?`（${history.map(r=>number(r.perShare)).join(' → ')} 元）`:''));
  observations.push('觀察營業現金流與每股自由現金流的延續性');
 }
 // Compare prices and averages from the same daily record, never a newer quote against old averages.
 const bias=finite(m?.close)&&finite(m?.ma20)&&m.ma20>0?100*(m.close/m.ma20-1):null;
 if(finite(bias)&&bias>15)risks.push(`與 MA20 正乖離 ${number(bias,'%')}，留意短線波動`);
 if(row.foreignStreak<=-5)risks.push('近 5 個有效交易日外資連續賣超');
 if(row.totalStreak<=-5)risks.push('近 5 個有效交易日三大法人連續賣超');
 if(finite(m?.yoy)&&m.yoy<0)risks.push(`最新單月營收年增 ${number(m.yoy,'%')}，留意營運動能`);
 const extra=financial as (typeof financial & {debtRatio?:number|null});
 if(finite(extra?.debtRatio)&&extra.debtRatio>60)risks.push(`負債比 ${number(extra.debtRatio,'%')}，留意財務負擔`);
 const observed=finite(bias)&&Array.isArray(row.days)&&row.days.length>=5;
 return {active,core:core.join('；'),risk:risks.join('；')||(observed?'已載入籌碼與均線未見明顯警示，持續留意量能變化':'持續觀察均線、法人籌碼與量能變化'),warning:risks.length>0,
  observation:[...new Set(observations)].join('；'),metrics:[
   ['本益比',number(m?.pe,' 倍')],['毛利率',number(financial?.rates?.gross,'%')],['月營收年增',number(m?.yoy,'%',true)],
  ]};
}
const StrategyResult=memo(function StrategyResult({row,rank,assessment,quoteDate,industry,selected,conditions,onOpen,onToggleWatch}:{
 row:Fact;rank:number;assessment:DecisionAssessment|null;quoteDate?:string;industry?:string;selected:boolean;
 conditions:string;onOpen:(symbol:string)=>void;onToggleWatch?:(symbol:string)=>void;
}){
 const [expanded,setExpanded]=useState(false);
 const detailsId=useId();
 const active=signatureConditions.filter(key=>row.truth[key]===true);
 const name=chineseStockName(row.symbol,row.name);
 const card=expanded?strategyCardCopy(row):null;
 const sector=expanded?stockIdentity(row.symbol)?.industry||industry:null;
 return <li className="strategy-result">
  <button type="button" className="strategy-result-row" aria-expanded={expanded} aria-controls={detailsId}
   onClick={()=>setExpanded(open=>!open)}>
   <span className="strategy-rank">{rank}</span>
   <span className="strategy-company"><strong title={name}>{name}</strong><small>{row.symbol}</small></span>
   <DecisionScoreBadge score={assessment?.value} date={assessment?.date}/>
   <span className="strategy-icons" aria-label={active.length?active.map(label).join('、'):undefined}>
    {active.map(key=><span key={key} title={label(key)} aria-hidden="true">{strategyIcons[key]}</span>)}
   </span>
   <span className="strategy-quote"><strong>{number(row.price)}</strong>
    <small className={finite(row.pct)?row.pct>0?'strategy-up':row.pct<0?'strategy-down':'':''}>{number(row.pct,'%',true)}</small>
   </span>
   <ChevronDown size={14} aria-hidden="true"/>
  </button>
  <div id={detailsId} hidden={!expanded}>{card&&<div className="strategy-detail">
   <div className="strategy-detail-meta">
    <div className="strategy-tags"><span>{row.market==='TPEx'?'上櫃':'上市'}</span>{sector&&<span>{sector}</span>}
     {active.map(key=><span key={key}>{label(key)}</span>)}</div>
    <small>行情 {quoteDate||row.metrics?.date||'—'}</small>
   </div>
   <dl className="strategy-copy"><div><dt>📌 核心條件</dt><dd>{card.core||conditions||'符合目前篩選條件'}</dd></div>
    <div data-warning={card.warning}><dt>⚠️ 風險提示</dt><dd>{card.risk}</dd></div>
    <div><dt>👀 關鍵觀察</dt><dd>{card.observation||'觀察均線、法人籌碼與量能變化'}</dd></div>
   </dl>
   <dl className="strategy-metrics">{card.metrics.map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
   <section className="strategy-assessment" aria-label="技術面攻防評析">
    <div className="strategy-assessment-head"><h3>技術面攻防評析</h3>
     {assessment?.verdict&&<b data-tone={assessment.verdict==='偏多關注'?'bullish':assessment.verdict==='保守看待'?'bearish':'neutral'}>{assessment.verdict}</b>}
    </div>
    {assessment?<dl className="strategy-metrics">{([
      ['近期支撐',assessment.support],['近期壓力',assessment.resistance],['第一目標',assessment.target],
     ] as const).map(([title,level])=><div key={title}><dt>{title}</dt>
       <dd>{formatPrice(level?.price,row.symbol)}</dd>{level?.label&&<small>{level.label}</small>}
     </div>)}</dl>:<small>暫無足夠的已收盤日 K 供評析。</small>}
   </section>
   <footer><button type="button" onClick={()=>onOpen(row.symbol)}>K 線與評析 <span aria-hidden="true">↗</span></button>
    <button type="button" aria-pressed={selected} onClick={()=>onToggleWatch?.(row.symbol)}>{selected?'已在自選':'＋自選'}</button></footer>
  </div>}</div>
 </li>;
});
export function StrategySelection({loading=false,facts,snapshot,resultQuotes,industries,watch,onToggleWatch,onPick,benchmarkStatus}:{
 loading?:boolean;facts:Fact[];snapshot:TodaySnapshot|null;resultQuotes:Map<string,TodayQuote>;industries:Record<string,string>;
 watch:string[];onToggleWatch?:(symbol:string)=>void;onPick:(symbol:string)=>void;benchmarkStatus?:string;
}){
 const [resultFilters,dispatchResultFilter]=useScreenResultFilters();
 const [query,setQuery]=useState('');
 const [composing,setComposing]=useState(false);
 const listFilter=useRef<HTMLInputElement>(null);
 useEffect(()=>{
  if(!query.trim()||composing)return;
  const timer=setTimeout(()=>{
   // Anchor the input just above the results, keeping it reachable above the keyboard.
   listFilter.current?.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  },300);
  return ()=>clearTimeout(timer);
 },[query,composing]);
 const [market,setMarket,marketReady]=useMarketSession('strategy-market','all');
 const [savedStrategies,setStrategies,strategyReady]=useMarketSession<StrategyFilter[]>('strategy-filters',[]);
 const [paused,setPaused]=useState(false);
 const [savedBands,setBands,bandsReady]=useMarketSession<ScoreBand[]>('strategy-score-bands',[]);
 const [order,setOrder]=useMarketSession<StrategyOrder>('strategy-sort','default');
 const [savedOverlays,setOverlays,overlaysReady]=useMarketSession<Overlay[]>('strategy-overlays',[]);
 const [frame,setFrame,frameReady]=useMarketSession<MinuteFrame|0>('strategy-minute-frame',0);
 const [savedPeriods,setPeriods,periodsReady]=useMarketSession<MinutePeriod[]>('strategy-minute-periods',[]);
 const bands=Array.isArray(savedBands)?savedBands:[];
 const strategies=useMemo(()=>Array.isArray(savedStrategies)
  ?savedStrategies.filter(value=>strategyOptions.some(([key])=>key===value)):[],[savedStrategies]);
 const activeOverlays=Array.isArray(savedOverlays)?savedOverlays:[];
 const periods=Array.isArray(savedPeriods)?savedPeriods.filter(period=>minutePeriods.includes(period)):[];
 const generation=snapshot?.generationId||'';
 const minuteActive=(frame===5||frame===15||frame===60)&&periods.length>0;
 const candidates=useMemo(()=>selectStrategyRows(facts,market,strategies,query,activeOverlays),
  [facts,market,strategies,query,activeOverlays]);
 const quotes=useMemo(()=>new Map((Array.isArray(snapshot?.quotes)?snapshot.quotes:[])
  .filter(quote=>quote?.symbol).map(quote=>[quote.market+':'+quote.symbol,quote])),[snapshot?.quotes]);
 const tradeDate=useMemo(()=>snapshot?.quoteDate||[...quotes.values()].reduce((date,quote)=>quote.date>date?quote.date:date,'')||snapshot?.date||'',
  [quotes,snapshot?.quoteDate,snapshot?.date]);
 const targets=useMemo(()=>candidates.map(row=>{
  const quote=quotes.get(row.market+':'+row.symbol);
  return {row,market:row.market,symbol:row.symbol,quoteDate:quote?.date||row.metrics?.date||undefined,
   quotePrice:quote?.close};
 }),[candidates,quotes]);
 const scoreTargets=useMemo<ScoreTarget[]>(()=>targets.map(({row,...target})=>target),[targets]);
 const ranges=scoreRanges(bands);
 const {readScore,readMinute,suspended}=useStrategyScan(scoreTargets,{
  generation:marketReady&&strategyReady&&bandsReady&&overlaysReady&&frameReady&&periodsReady?generation:'',
  tradeDate,frame:minuteActive?frame:0,ranges,paused,
 });
 const evaluated=targets.map(target=>{
  const assessment=readScore(target);
  const minute=assessment!==undefined&&scoreWithinRanges(assessment?.value,ranges)&&minuteActive?readMinute(target):undefined;
  const status=assessment===undefined?'pending':!scoreWithinRanges(assessment?.value,ranges)?'excluded':
   minuteActive?minuteFilterStatus(minute,periods):'match';
  return {...target,assessment,minute,status};
 });
 const scanned=evaluated.filter(row=>row.status!=='pending').length;
 const incomplete=evaluated.filter(row=>row.status==='insufficient');
 const unavailable=evaluated.filter(row=>row.status==='unavailable');
 const missingScores=evaluated.filter(row=>row.assessment===null).length;
 const matching=evaluated.filter(row=>row.status==='match')
  .sort((a,b)=>compareScores(a.assessment?.value,b.assessment?.value,order));
 const pending=scanned<candidates.length;
 // A new score must not move the row currently being read. Release the
 // full sorted set at completion, or when the user explicitly pauses.
 const viewKey=JSON.stringify([market,strategies,bands,order,activeOverlays,frame,periods,query]);
 const committed=useRef<{key:string;rows:typeof matching}|null>(null);
 const updating=(pending||loading)&&!suspended;
 const retained=updating&&committed.current?.key===viewKey&&committed.current.rows.length?committed.current.rows:null;
 const baseRows=retained??matching;
 useEffect(()=>{
  if(!updating||(!retained&&matching.length>=10))committed.current={key:viewKey,rows:matching};
 },[updating,retained,matching,viewKey]);
 const quotePasses=(row:Fact)=>passesResultQuoteFilters(resultQuotes.get(resultStockKey(row)),resultFilters);
 const industryFor=(row:Fact)=>screenResultIndustry(row,industries);
 const quickRows=baseRows.filter(({row})=>quotePasses(row));
 const {groups,industry,rows:displayed}=useScreenIndustry(quickRows,resultFilters,
  ({row})=>industryFor(row),dispatchResultFilter,loading||pending);
 const resultSymbols=useRef<string[]>([]);
 resultSymbols.current=displayed.map(({row})=>row.symbol);
 const conditions=overlays.filter(([key])=>activeOverlays.includes(key)).map(([,name])=>name).join('、');
 const open=useCallback((symbol:string)=>openTechnicalStock(symbol,resultSymbols.current,'戰法選股',onPick),[onPick]);
 const waiting=loading||!generation||!marketReady||!strategyReady||!bandsReady||!overlaysReady||!frameReady||!periodsReady;
 const scoreNotice=missingScoreNotice(waiting,pending,missingScores);
 const rules=[
  ...strategies.map(key=>({name:strategyOptions.find(([id])=>id===key)![1],
   test:(r:Fact)=>rulesFor(key).some(c=>r.truth[c])?true:rulesFor(key).every(c=>r.truth[c]===false)?false:undefined,
   remove:()=>setStrategies(toggle(strategies,key))})),
  ...overlays.filter(([key])=>activeOverlays.includes(key)).map(([key,name,keys])=>({name,
   test:(r:Fact)=>keys.some(c=>r.truth[c]===false)?false:keys.every(c=>r.truth[c])?true:undefined,
   remove:()=>setOverlays(toggle(activeOverlays,key))}))
 ];
 const scope=useMemo(()=>selectStrategyRows(facts,market,[],query),[facts,market,query]);
 const missing=scope.filter(r=>rules.some(rule=>rule.test(r)===undefined)&&!rules.some(rule=>rule.test(r)===false)).length;
 // Relaxing upstream filters must not start additional score or minute scans.
 const downstream=[
  ...(bands.length?[{name:'評析分數',test:(r:Pick<typeof evaluated[number],'assessment'|'minute'>)=>r.assessment?scoreWithinRanges(r.assessment.value,ranges):undefined,remove:()=>setBands([])}]:[]),
  ...(minuteActive?periods.map(period=>({name:frame+' 分 K MA'+period,test:(r:Pick<typeof evaluated[number],'assessment'|'minute'>)=>{
   const status=minuteFilterStatus(r.minute,[period]);return status==='match'?true:status==='below'?false:undefined;
  },remove:()=>setPeriods(toggle(periods,period))})):[])
 ];
 const rescue=(()=>{
  if(waiting||pending||displayed.length>=3||rules.length+downstream.length<2)return null;
  const scoped=scope.filter(row=>quotePasses(row)&&(!industry||industryFor(row)===industry));
  if(!downstream.length)return suggestRelaxation(scoped,rules,displayed.length);
  // Include excluded stocks only when cached evidence can verify the remaining filters.
  const cached=scoped.map(row=>{
   const quote=quotes.get(row.market+':'+row.symbol);
   const target={symbol:row.symbol,market:row.market,quoteDate:quote?.date||row.metrics?.date,quotePrice:quote?.close};
   return {row,assessment:readScore(target),minute:minuteActive?readMinute(target):undefined};
  });
  return suggestRelaxation(cached,[...downstream,...rules.map(rule=>({...rule,test:(item:typeof cached[number])=>rule.test(item.row)}))],displayed.length);
 })();
 const reset=()=>{
  setQuery('');setMarket('all');setOrder('default');setStrategies([]);setBands([]);
  setOverlays([]);setFrame(0);setPeriods([]);dispatchResultFilter({type:'reset'});
 };
 return <section className="strategy-selection" aria-label="戰法選股">
  <header className="strategy-heading"><h2>戰法選股</h2></header>
  <div className="strategy-filters">
   <label>市場<select value={market} onChange={e=>{setMarket(e.target.value);}}><option value="all">全部</option><option value="TWSE">上市</option><option value="TPEx">上櫃</option></select></label>
   <label>排序<select value={order} onChange={event=>setOrder(event.target.value as StrategyOrder)}>
    <option value="default">預設排序</option><option value="high">分數由高到低</option><option value="low">分數由低到高</option>
   </select></label>
   <label>分 K 均線<select value={frame} onChange={event=>setFrame(Number(event.target.value) as MinuteFrame|0)}>
    <option value={0}>不啟用</option>{([5,15,60] as const).map(value=><option key={value} value={value}>{value} 分 K</option>)}
   </select></label>
  </div>
  <div className="strategy-chip-groups">
   <fieldset><legend>週期／戰法{strategies.length?' · 交集':' · 不限'}</legend>
    <div className="strategy-filter-checks">{strategyOptions.map(([key,name])=><label key={key}>
     <input type="checkbox" checked={strategies.includes(key)} onChange={()=>setStrategies(toggle(strategies,key))}/>
     <span>{name}</span>
    </label>)}</div>
   </fieldset>
   <fieldset><legend>評析分數{!bands.length?' · 全部':''}</legend><div>
    {scoreBands.map(([band])=><button type="button" key={band} aria-pressed={bands.includes(band)} onClick={()=>setBands(toggle(bands,band))}>{band}</button>)}
   </div></fieldset>
   <fieldset><legend>籌碼／技術條件</legend><div>
    {overlays.map(([key,name])=><button type="button" key={key} aria-pressed={activeOverlays.includes(key)} onClick={()=>setOverlays(toggle(activeOverlays,key))}>{name}</button>)}
   </div></fieldset>
   {frame!==0&&<fieldset><legend>{frame} 分 K · {periods.length?'符合全部所選均線':'勾選均線以啟用'}</legend><div>
    {minutePeriods.map(period=><button type="button" key={period} aria-pressed={periods.includes(period)} onClick={()=>setPeriods(toggle(periods,period))}>MA{period}</button>)}
   </div></fieldset>}
  </div>
  <ScreenQuoteFilters filters={resultFilters} dispatch={dispatchResultFilter}/>
  <div className="smart-filter-actions"><button type="button" onClick={reset}>一鍵清除條件</button></div>
  <div className="screen-search strategy-list-filter">
   <label htmlFor="strategy-list-query">篩選本頁清單</label>
   <input ref={listFilter} id="strategy-list-query" placeholder="代號或名稱" autoComplete="off"
    value={query} onChange={e=>setQuery(e.target.value)} onCompositionStart={()=>setComposing(true)}
    onCompositionEnd={()=>setComposing(false)} onKeyDown={e=>{
     if(e.key==='Enter'&&!e.nativeEvent.isComposing)e.currentTarget.blur();
    }}/>
   {query&&<button type="button" aria-label="清除本頁篩選" onClick={()=>{setQuery('');listFilter.current?.focus();}}>×</button>}
  </div>
  <div className="strategy-progress">
   {(strategies.includes('relativeStrength')||strategies.includes('short'))&&benchmarkStatus&&<p role="status">{benchmarkStatus}</p>}
   <p role="status">{!waiting&&!pending&&!displayed.length&&(missing||incomplete.length||unavailable.length||bands.length&&missingScores)
    ?'部分資料不足，無法確認結果'
    :scanMessage(waiting,pending,suspended,scanned,candidates.length,displayed.length,query)}{retained&&' · 完成後更新排序'}</p>
   {!waiting&&missing>0&&<small>有 {missing} 檔缺少戰法或籌碼資料</small>}
   {rescue&&<div className="smart-filter-actions"><span>依已讀資料，「{rescue.name}」{rescue.added?'單獨淘汰最多（'+rescue.added+' 檔）':'排除最多（'+rescue.excluded+' 檔），仍受其他條件限制'}，放寬後可確認 {rescue.total} 檔。</span><button onClick={rescue.remove}>放寬此條件</button></div>}
   {generation&&pending&&<button type="button" className="strategy-pause" aria-pressed={paused}
    onClick={()=>setPaused(value=>!value)}>{paused?'繼續':'暫停'}</button>}
  </div>
  {(scoreNotice||incomplete.length>0||unavailable.length>0)&&<div className="strategy-minute-status">
   {scoreNotice&&<p>{scoreNotice}</p>}
   {incomplete.length>0&&<details><summary>分 K 樣本不足 {incomplete.length} 檔</summary><p>{incomplete.map(row=>row.symbol+'（'+(row.minute?.samples??0)+' 根）').join('、')}</p></details>}
   {unavailable.length>0&&<details><summary>分 K 資料未取得 {unavailable.length} 檔</summary><p>{unavailable.map(row=>row.symbol).join('、')}</p></details>}
  </div>}
  {(!waiting&&!pending||baseRows.length>0)&&<ScreenIndustryStrip groups={groups} total={quickRows.length}
   industry={industry} dispatch={dispatchResultFilter}/>}
  <ol className="strategy-results">{displayed.map(({row,assessment,quoteDate},index)=>{
   const key=row.market+':'+row.symbol;
   return <StrategyResult key={key} row={row} rank={index+1} assessment={assessment??null}
    quoteDate={quoteDate} industry={industryFor(row)}
    selected={watch?.includes(row.symbol)===true} conditions={conditions} onOpen={open}
    onToggleWatch={onToggleWatch}/>;
  })}</ol>

 </section>;
}
