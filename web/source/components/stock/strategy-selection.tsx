'use client';
import {useMemo,useState} from 'react';
import {useMarketSession} from '@/lib/market-session';
import {DECISION_SCORE_BATCH,useDecisionScores} from '@/lib/decision-score-client';
import {minuteFilterStatus,minutePeriods,useStrategyMinuteReads,type MinuteFrame,type MinutePeriod} from '@/lib/strategy-minute-screen';
import {smartConditions,type Condition, type smartStockFacts} from '@/lib/smart-stock-screen';
import type {TodaySnapshot} from '@/lib/today-dashboard-model';
import {chineseStockName} from '@/lib/stock-display';
import {stockIdentity} from '@/lib/stock-universe';
import {openTechnicalStock} from './stock-detail-tabs';
import {DecisionScoreBadge} from './decision-score-badge';
import './strategy-selection.css';

type SignatureCondition='burger'|'threeRatesUp'|'relativeStrength'|'cashFountain';
export const signatureConditions:SignatureCondition[]=['burger','threeRatesUp','relativeStrength','cashFountain'];
type Fact=ReturnType<typeof smartStockFacts>[number];
export type StrategyCycle='any'|'all'|'short'|'long'|SignatureCondition;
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
const MINUTE_SCREEN_LIMIT=120;
const shortStrategies:Condition[]=['burger','relativeStrength'];
const longStrategies:Condition[]=['threeRatesUp','cashFountain'];
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const number=(value:unknown,suffix='',signed=false)=>finite(value)?`${signed&&value>0?'+':''}${value.toLocaleString('zh-TW',{minimumFractionDigits:2,maximumFractionDigits:2})}${suffix}`:'—';
const label=(key:Condition)=>smartConditions.find(row=>row[0]===key)?.[1]||'';
function toggle<T extends string|number>(values:T[],value:T){
 return values.includes(value)?values.filter(entry=>entry!==value):[...values,value];
}
export function matchesScoreBand(value:number|undefined,bands:ScoreBand[]){
 return !bands.length||finite(value)&&scoreBands.some(([band,min,max])=>bands.includes(band)&&value>=min&&value<=max);
}
function compareScores(a:number|undefined,b:number|undefined,order:StrategyOrder){
 if(order==='default'||a===b)return 0;
 if(a===undefined)return 1;
 if(b===undefined)return -1;
 return order==='high'?b-a:a-b;
}
export function selectStrategyRows(facts:Fact[],market:string,cycle:StrategyCycle,query='',activeOverlays:Overlay[]=[]){
 const allowed=cycle==='short'?shortStrategies:cycle==='long'?longStrategies:cycle==='all'||cycle==='any'?signatureConditions:[cycle];
 const required=overlays.filter(([key])=>activeOverlays.includes(key)).flatMap(([, ,conditions])=>conditions);
 const search=query.trim().toLowerCase();
 return facts.filter(row=>(market==='all'||row.market===market)&&(cycle==='any'||allowed.some(key=>row.truth[key]===true))&&
  required.every(key=>row.truth[key]===true)&&
  (!search||`${row.symbol} ${chineseStockName(row.symbol,row.name)}`.toLowerCase().includes(search)))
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
  const history=m?.cashFlow?.history.slice(-3)||[];
  core.push('每股自由現金流成長'+(history.length?`（${history.map(r=>number(r.perShare)).join(' → ')} 元）`:''));
  observations.push('觀察營業現金流與每股自由現金流的延續性');
 }
 // Compare prices and averages from the same daily record, never a newer quote against old averages.
 const bias=finite(m?.close)&&finite(m?.ma20)&&m.ma20>0?100*(m.close/m.ma20-1):null;
 if(finite(bias)&&bias>15)risks.push(`與 MA20 正乖離 ${number(bias,'%')}，留意短線波動`);
 if(row.foreignStreak<=-5)risks.push('近 5 個有效交易日外資連續賣超');
 if(row.totalStreak<=-5)risks.push('近 5 個有效交易日三大法人連續賣超');
 if(finite(m?.yoy)&&m.yoy<0)risks.push(`最新單月營收年增 ${number(m.yoy,'%')}，留意營運動能`);
 // These fields are optional in the batch summary; never substitute quarterly EPS for TTM EPS.
 const extra=financial as (typeof financial & {roe?:number|null;debtRatio?:number|null;ttmEps?:number|null});
 if(finite(extra?.debtRatio)&&extra.debtRatio>60)risks.push(`負債比 ${number(extra.debtRatio,'%')}，留意財務負擔`);
 const observed=finite(bias)&&row.days.length>=5;
 return {active,core:core.join('；'),risk:risks.join('；')||(observed?'已載入籌碼與均線未見明顯警示，持續留意量能變化':'持續觀察均線、法人籌碼與量能變化'),warning:risks.length>0,
  observation:[...new Set(observations)].join('；'),metrics:[
   ['本益比',number(m?.pe,' 倍')],['ROE',number(extra?.roe,'%')],['毛利率',number(financial?.rates?.gross,'%')],
   ['月營收年增',number(m?.yoy,'%',true)],['近 4 季 EPS',number(extra?.ttmEps,' 元')],['負債比',number(extra?.debtRatio,'%')],
  ]};
}
export function StrategySelection({facts,snapshot,watch,onToggleWatch,onPick,query=''}:{facts:Fact[];snapshot:TodaySnapshot|null;watch:string[];onToggleWatch?:(symbol:string)=>void;onPick:(symbol:string)=>void;query?:string}){
 const [market,setMarket]=useMarketSession('strategy-market','all');
 const [cycle,setCycle]=useMarketSession<StrategyCycle>('strategy-cycle','all');
 const [bands,setBands]=useMarketSession<ScoreBand[]>('strategy-score-bands',[]);
 const [order,setOrder]=useMarketSession<StrategyOrder>('strategy-sort','default');
 const [activeOverlays,setOverlays]=useMarketSession<Overlay[]>('strategy-overlays',[]);
 const [frame,setFrame]=useMarketSession<MinuteFrame|0>('strategy-minute-frame',0);
 const [periods,setPeriods]=useMarketSession<MinutePeriod[]>('strategy-minute-periods',[]);
 const generation=snapshot?.generationId||'';
 const minuteActive=frame!==0&&periods.length>0;
 const scope=JSON.stringify([market,cycle,query,generation,bands,activeOverlays,frame,periods]);
 const [requested,setRequested]=useState({scope:'',limit:DECISION_SCORE_BATCH});
 const limit=requested.scope===scope?requested.limit:DECISION_SCORE_BATCH;
 const candidates=useMemo(()=>selectStrategyRows(facts,market,cycle,query,activeOverlays),[facts,market,cycle,query,activeOverlays]);
 const max=minuteActive?Math.min(candidates.length,MINUTE_SCREEN_LIMIT):candidates.length;
 const quotes=useMemo(()=>new Map(snapshot?.quotes.map(quote=>[quote.market+':'+quote.symbol,quote])),[snapshot?.quotes]);
 const admitted=candidates.slice(0,Math.min(limit,max)).map(row=>({row,market:row.market,symbol:row.symbol,
  quoteDate:quotes.get(row.market+':'+row.symbol)?.date||row.metrics?.date}));
 const scoreTargets=admitted.map(({market,symbol,quoteDate})=>({market,symbol,quoteDate}));
 const readScore=useDecisionScores(scoreTargets,generation);
 const scored=admitted.map(target=>({...target,score:readScore(target)}));
 const pending=scored.some(row=>row.score===undefined);
 const eligible=scored.filter(({score})=>matchesScoreBand(score?.value,bands));
 const minuteTargets=minuteActive&&(!bands.length||!pending)?eligible.map(({market,symbol,quoteDate})=>({market,symbol,quoteDate})):[];
 const readMinute=useStrategyMinuteReads(minuteTargets,minuteActive?frame:0,generation);
 const evaluated=eligible.map(row=>({...row,minuteStatus:minuteActive?minuteFilterStatus(readMinute(row),periods):'match'}));
 const minutePending=minuteActive&&evaluated.some(row=>row.minuteStatus==='pending');
 const incomplete=evaluated.filter(row=>row.minuteStatus==='insufficient');
 const unavailable=evaluated.filter(row=>row.minuteStatus==='unavailable');
 const displayed=evaluated.filter(row=>row.minuteStatus==='match')
  .sort((a,b)=>compareScores(a.score?.value,b.score?.value,order));
 const rows=displayed.map(({row})=>row);
 const sectors=useMemo(()=>{
  const map=new Map<string,string>();
  for(const sector of snapshot?.sectors||[])for(const member of sector.members){const key=member.market+':'+member.symbol;if(!map.has(key))map.set(key,sector.name);}
  return map;
 },[snapshot?.sectors]);
 function open(row:Fact){
  openTechnicalStock(row.symbol,rows.map(item=>item.symbol),'戰法選股',onPick);
 }
 return <section className="strategy-selection" aria-label="戰法選股">
  <header className="strategy-heading"><div><small>四大戰法 · 客觀條件觀察</small><h2>戰法選股</h2></div><span>{bands.length||minuteActive?'已符合 '+rows.length:'候選 '+candidates.length} 檔</span></header>
  <div className="strategy-filters">
   <label>市場<select value={market} onChange={e=>{setMarket(e.target.value);}}><option value="all">全部</option><option value="TWSE">上市</option><option value="TPEx">上櫃</option></select></label>
   <label>週期／戰法<select value={cycle} onChange={event=>setCycle(event.target.value as StrategyCycle)}>
    <option value="any">不限戰法</option><option value="all">四大戰法</option><option value="short">短線動能</option><option value="long">中長線體質</option>
    {signatureConditions.map(key=><option key={key} value={key}>{label(key)}</option>)}
   </select></label>
   <label>排序<select value={order} onChange={event=>setOrder(event.target.value as StrategyOrder)}>
    <option value="default">預設排序</option><option value="high">分數由高到低</option><option value="low">分數由低到高</option>
   </select></label>
   <label>分 K 均線<select value={frame} onChange={event=>setFrame(Number(event.target.value) as MinuteFrame|0)}>
    <option value={0}>不啟用</option>{([5,15,60] as const).map(value=><option key={value} value={value}>{value} 分 K</option>)}
   </select></label>
  </div>
  <div className="strategy-chip-groups">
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
  {scored.length>0&&<p className="strategy-score-status">評析按批載入（沒有持有） · {scored.filter(item=>item.score!=null).length} / {scored.length} 檔有分數</p>}
  {minuteActive&&admitted.length>0&&<div className="strategy-minute-status">
   <p role="status">已檢查 {evaluated.filter(row=>row.minuteStatus!=='pending').length} / {eligible.length} 檔 {frame} 分 K{bands.length&&pending?' · 評析分數載入中':''} · 符合 {rows.length} 檔</p>
   {incomplete.length>0&&<details><summary>分 K 樣本不足 {incomplete.length} 檔</summary><p>{incomplete.map(row=>row.symbol+'（'+(readMinute(row)?.samples??0)+' 根）').join('、')}</p></details>}
   {unavailable.length>0&&<details><summary>分 K 資料未取得 {unavailable.length} 檔</summary><p>{unavailable.map(row=>row.symbol).join('、')}</p></details>}
  </div>}
  <div className="strategy-cards">{displayed.map(({row,score})=>{
   const card=strategyCardCopy(row),selected=watch.includes(row.symbol),industry=stockIdentity(row.symbol)?.industry||sectors.get(row.market+':'+row.symbol)||'產業 —';
   return <article className="strategy-card" key={row.market+':'+row.symbol}>
    <header><div><h3>{chineseStockName(row.symbol,row.name)} <small>{row.symbol}</small> <DecisionScoreBadge score={score?.value} date={score?.date}/></h3><div className="strategy-tags"><span>{row.market==='TPEx'?'上櫃':'上市'}</span><span>{industry}</span></div></div><div className="strategy-badges">{card.active.map(key=><span key={key}>{label(key)}</span>)}</div></header>
    <div className="strategy-price"><strong>{number(row.price)}</strong><b className={finite(row.pct)?row.pct>0?'strategy-up':row.pct<0?'strategy-down':'':''}>{number(row.pct,'%',true)}</b><small>行情 {quotes.get(row.market+':'+row.symbol)?.date||row.metrics?.date||'—'}</small></div>
    <dl className="strategy-copy"><div><dt>📌 核心條件</dt><dd>{card.core||(activeOverlays.length?overlays.filter(([key])=>activeOverlays.includes(key)).map(([,name])=>name).join('、'):'符合目前篩選條件')}</dd></div><div data-warning={card.warning}><dt>⚠️ 風險提示</dt><dd>{card.risk}</dd></div><div><dt>👀 關鍵觀察</dt><dd>{card.observation||'觀察均線、法人籌碼與量能變化'}</dd></div></dl>
    <dl className="strategy-metrics">{card.metrics.map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    <footer><button onClick={()=>open(row)}>K 線與評析 <span aria-hidden="true">↗</span></button><button aria-pressed={selected} onClick={()=>onToggleWatch?.(row.symbol)}>{selected?'已在自選':'＋自選'}</button></footer>
   </article>;
  })}</div>
  {!rows.length&&<p className="strategy-empty">{minutePending?'分 K 檢查中…':bands.length&&pending?'評析分數載入中…':'目前已載入資料尚無符合此篩選的個股。'}</p>}
  {max>limit&&<button type="button" className="strategy-more" disabled={pending||minutePending} onClick={()=>setRequested({scope,limit:limit+DECISION_SCORE_BATCH})}>載入下一批（{scored.length}/{max}）</button>}
  {minuteActive&&candidates.length>max&&<p className="strategy-score-status">每組條件最多檢查 {MINUTE_SCREEN_LIMIT} 檔候選，可縮小篩選範圍。</p>}
 </section>;
}
