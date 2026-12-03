'use client';
import {useMemo,useState} from 'react';
import {useMarketSession} from '@/lib/market-session';
import {DECISION_SCORE_BATCH,useDecisionScores} from '@/lib/decision-score-client';
import {smartConditions,type Condition, type smartStockFacts} from '@/lib/smart-stock-screen';
import type {TodaySnapshot} from '@/lib/today-dashboard-model';
import {chineseStockName} from '@/lib/stock-display';
import {stockIdentity} from '@/lib/stock-universe';
import {openTechnicalStock} from './stock-detail-tabs';
import {DecisionScoreBadge} from './decision-score-badge';
import './strategy-selection.css';

export const signatureConditions:Condition[]=['burger','threeRatesUp','relativeStrength','cashFountain'];
type Fact=ReturnType<typeof smartStockFacts>[number];
export type StrategyCycle='all'|'short'|'long';
const shortStrategies:Condition[]=['burger','relativeStrength'];
const longStrategies:Condition[]=['threeRatesUp','cashFountain'];
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const number=(value:unknown,suffix='',signed=false)=>finite(value)?`${signed&&value>0?'+':''}${value.toLocaleString('zh-TW',{minimumFractionDigits:2,maximumFractionDigits:2})}${suffix}`:'—';
const label=(key:Condition)=>smartConditions.find(row=>row[0]===key)?.[1]||'';
export function selectStrategyRows(facts:Fact[],market:string,cycle:StrategyCycle,query=''){
 const allowed=cycle==='short'?shortStrategies:cycle==='long'?longStrategies:signatureConditions;
 const search=query.trim().toLowerCase();
 return facts.filter(row=>(market==='all'||row.market===market)&&allowed.some(key=>row.truth[key]===true)&&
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
 const scope=JSON.stringify([market,cycle,query,snapshot?.generationId]);
 const [requested,setRequested]=useState({scope:'',limit:DECISION_SCORE_BATCH});
 const limit=requested.scope===scope?requested.limit:DECISION_SCORE_BATCH;
 const [minimum,setMinimum]=useMarketSession('strategy-score-minimum',0);
 const [scoreOrder,setScoreOrder]=useMarketSession('strategy-score-order',false);
 const candidates=useMemo(()=>selectStrategyRows(facts,market,cycle,query),[facts,market,cycle,query]);
 const quotes=useMemo(()=>new Map(snapshot?.quotes.map(quote=>[quote.market+':'+quote.symbol,quote])),[snapshot?.quotes]);
 const admitted=candidates.slice(0,limit).map(row=>({row,market:row.market,symbol:row.symbol,
  quoteDate:quotes.get(row.market+':'+row.symbol)?.date||row.metrics?.date}));
 const readScore=useDecisionScores(admitted.map(({market,symbol,quoteDate})=>({market,symbol,quoteDate})),snapshot?.generationId||'');
 const scored=admitted.map(target=>({...target,score:readScore(target)}));
 const pending=scored.some(row=>row.score===undefined);
 const displayed=scored.filter(({score})=>!minimum||(score?.value??-1)>=minimum);
 if(scoreOrder)displayed.sort((a,b)=>(b.score?.value??-1)-(a.score?.value??-1));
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
  <header className="strategy-heading"><div><small>四大戰法 · 客觀條件觀察</small><h2>戰法選股</h2></div><span>{minimum?rows.length:candidates.length} 檔</span></header>
  <div className="strategy-filters">
   <label>市場<select value={market} onChange={e=>{setMarket(e.target.value);}}><option value="all">全部</option><option value="TWSE">上市</option><option value="TPEx">上櫃</option></select></label>
   <label>週期／戰法<select value={cycle} onChange={e=>{setCycle(e.target.value as StrategyCycle);}}><option value="all">全部</option><option value="short">短線動能（雙層漢堡・脫離引力）</option><option value="long">中長線體質（三級火箭・現金噴泉）</option></select></label>
   <label>評析分數<select value={minimum} onChange={event=>setMinimum(Number(event.target.value))}>
    <option value={0}>全部</option>{[70,75,80,85].map(score=><option key={score} value={score}>{score} 分以上</option>)}
   </select></label>
   <label>排序<select value={scoreOrder?'score':'strategy'} onChange={event=>setScoreOrder(event.target.value==='score')}>
    <option value="strategy">戰法符合數</option><option value="score">評析分數高→低</option>
   </select></label>
  </div>
  {scored.length>0&&<p className="strategy-score-status">評析按批載入（沒有持有） · 目前 {scored.filter(item=>item.score!=null).length} / {scored.length} 檔有分數</p>}
  <div className="strategy-cards">{displayed.map(({row,score})=>{
   const card=strategyCardCopy(row),selected=watch.includes(row.symbol),industry=stockIdentity(row.symbol)?.industry||sectors.get(row.market+':'+row.symbol)||'產業 —';
   return <article className="strategy-card" key={row.market+':'+row.symbol}>
    <header><div><h3>{chineseStockName(row.symbol,row.name)} <small>{row.symbol}</small> <DecisionScoreBadge score={score?.value} date={score?.date}/></h3><div className="strategy-tags"><span>{row.market==='TPEx'?'上櫃':'上市'}</span><span>{industry}</span></div></div><div className="strategy-badges">{card.active.map(key=><span key={key}>{label(key)}</span>)}</div></header>
    <div className="strategy-price"><strong>{number(row.price)}</strong><b className={finite(row.pct)?row.pct>0?'strategy-up':row.pct<0?'strategy-down':'':''}>{number(row.pct,'%',true)}</b><small>行情 {quotes.get(row.market+':'+row.symbol)?.date||row.metrics?.date||'—'}</small></div>
    <dl className="strategy-copy"><div><dt>📌 核心條件</dt><dd>{card.core}</dd></div><div data-warning={card.warning}><dt>⚠️ 風險提示</dt><dd>{card.risk}</dd></div><div><dt>👀 關鍵觀察</dt><dd>{card.observation}</dd></div></dl>
    <dl className="strategy-metrics">{card.metrics.map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    <footer><button onClick={()=>open(row)}>K 線與評析 <span aria-hidden="true">↗</span></button><button aria-pressed={selected} onClick={()=>onToggleWatch?.(row.symbol)}>{selected?'已在自選':'＋自選'}</button></footer>
   </article>;
  })}</div>
  {!rows.length&&<p className="strategy-empty">{minimum&&pending?'評析載入後會顯示達標個股。':'目前已載入資料尚無符合此篩選的個股。'}</p>}
  {candidates.length>limit&&<button className="strategy-more" disabled={pending} onClick={()=>setRequested({scope,limit:limit+DECISION_SCORE_BATCH})}>載入下一批（{scored.length}/{candidates.length}）</button>}
 </section>;
}
