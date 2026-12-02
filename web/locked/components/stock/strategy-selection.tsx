'use client';
import {useMemo} from 'react';
import {useMarketSession,selectStockPool} from '@/lib/market-session';
import {smartConditions,type Condition, type smartStockFacts} from '@/lib/smart-stock-screen';
import type {TodaySnapshot} from '@/lib/today-dashboard-model';
import {chineseStockName} from '@/lib/stock-display';
import {stockIdentity} from '@/lib/stock-universe';
import {STOCK_TAB_STORAGE} from './stock-detail-tabs';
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
 const [limit,setLimit]=useMarketSession('strategy-limit',30);
 const rows=useMemo(()=>selectStrategyRows(facts,market,cycle,query),[facts,market,cycle,query]);
 const sectors=useMemo(()=>{
  const map=new Map<string,string>();
  for(const sector of snapshot?.sectors||[])for(const member of sector.members){const key=member.market+':'+member.symbol;if(!map.has(key))map.set(key,sector.name);}
  return map;
 },[snapshot?.sectors]);
 function open(row:Fact){
  selectStockPool(rows.map(item=>item.symbol),'戰法選股');
  try{localStorage.setItem(STOCK_TAB_STORAGE,'technical');}catch{}
  const url=new URL(location.href);url.searchParams.set('detailTab','technical');history.replaceState(history.state,'',url);
  onPick(row.symbol);
 }
 return <section className="strategy-selection" aria-label="戰法選股">
  <header className="strategy-heading"><div><small>四大戰法 · 客觀條件觀察</small><h2>戰法選股</h2></div><span>{rows.length} 檔</span></header>
  <div className="strategy-filters">
   <label>市場<select value={market} onChange={e=>{setMarket(e.target.value);setLimit(30);}}><option value="all">全部</option><option value="TWSE">上市</option><option value="TPEx">上櫃</option></select></label>
   <label>週期／戰法<select value={cycle} onChange={e=>{setCycle(e.target.value as StrategyCycle);setLimit(30);}}><option value="all">全部</option><option value="short">短線動能（雙層漢堡・脫離引力）</option><option value="long">中長線體質（三級火箭・現金噴泉）</option></select></label>
  </div>
  <div className="strategy-cards">{rows.slice(0,limit).map(row=>{
   const card=strategyCardCopy(row),selected=watch.includes(row.symbol),industry=stockIdentity(row.symbol)?.industry||sectors.get(row.market+':'+row.symbol)||'產業 —';
   return <article className="strategy-card" key={row.market+':'+row.symbol}>
    <header><div><h3>{chineseStockName(row.symbol,row.name)} <small>{row.symbol}</small></h3><div className="strategy-tags"><span>{row.market==='TPEx'?'上櫃':'上市'}</span><span>{industry}</span></div></div><div className="strategy-badges">{card.active.map(key=><span key={key}>{label(key)}</span>)}</div></header>
    <div className="strategy-price"><strong>{number(row.price)}</strong><b className={finite(row.pct)?row.pct>0?'strategy-up':row.pct<0?'strategy-down':'':''}>{number(row.pct,'%',true)}</b><small>行情 {snapshot?.quotes.find(q=>q.market===row.market&&q.symbol===row.symbol)?.date||row.metrics?.date||'—'}</small></div>
    <dl className="strategy-copy"><div><dt>📌 核心條件</dt><dd>{card.core}</dd></div><div data-warning={card.warning}><dt>⚠️ 風險提示</dt><dd>{card.risk}</dd></div><div><dt>👀 關鍵觀察</dt><dd>{card.observation}</dd></div></dl>
    <dl className="strategy-metrics">{card.metrics.map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    <footer><button onClick={()=>open(row)}>K 線與評析 <span aria-hidden="true">↗</span></button><button aria-pressed={selected} onClick={()=>onToggleWatch?.(row.symbol)}>{selected?'已在自選':'＋自選'}</button></footer>
   </article>;
  })}</div>
  {!rows.length&&<p className="strategy-empty">目前已載入資料尚無符合此篩選的個股。</p>}
  {rows.length>limit&&<button className="strategy-more" onClick={()=>setLimit(value=>value+30)}>顯示更多（{Math.min(limit,rows.length)} / {rows.length}）</button>}
 </section>;
}
