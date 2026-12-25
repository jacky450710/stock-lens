'use client';

import {useEffect,useMemo,useRef,useState} from 'react';
import {readApiJson} from '@/lib/client-api-error';
import {cachedHotTrends,loadHotTrends} from '@/lib/hot-stock-trend-client';
import {formatPrice} from '@/lib/price-format';
import {selectStockPool} from '@/lib/market-session';
import {cachedIntradayForDay} from '@/lib/intraday-client-cache';
import {resultStockKey} from '@/lib/screen-result-filters';
import {withRequestTimeout} from '@/lib/request-timeout';
import {
 hotIndustryLabel,hotRankingTabs,officialQuoteChange,rankHotStocks,selectHotSparkline,sparklineSegments,
 type HotHistory,type HotHistoryPublication,type HotRanking,type HotTrendRow,
} from '@/lib/hot-stock-ranking';
import type {TodaySnapshot} from '@/lib/today-dashboard-model';
import {useScrollStrip} from './use-scroll-strip';
import './hot-stock-ranking.css';

const initialLimit=30;
const emptyHistory=new Map<string,HotHistory>();
let retained:{key:string;rows:Map<string,HotHistory>}|undefined;
let pending:{key:string;task:Promise<Map<string,HotHistory>>}|undefined;

function hotHistory(key:string,date:string){
 if(retained?.key===key)return Promise.resolve(retained.rows);
 if(pending?.key===key)return pending.task;
 const task=withRequestTimeout(35_000,signal=>fetch('/api/today-dashboard?screen=hot-history-market',{signal}).then(readApiJson))
  .then((value:HotHistoryPublication)=>{
   if(value?.kind!=='hot-history-market'||value.asOf!==date||!value.generationId||
      !Array.isArray(value.records)||!value.records.length){
    throw Error('HOT_HISTORY_PUBLICATION_MISMATCH');
   }
   const rows=new Map(value.records.filter(row=>row?.date===date&&Array.isArray(row.closes)).map(row=>[resultStockKey(row),row]));
   if(pending?.task===task)retained={key,rows};
   return rows;
  }).finally(()=>{if(pending?.task===task)pending=undefined;});
 pending={key,task};
 return task;
}

const number=(n:number,digits:number)=>n.toLocaleString('zh-TW',{maximumFractionDigits:digits});
const percent=(n:number|null|undefined)=>typeof n==='number'&&Number.isFinite(n)?(n>0?'+':'')+n.toFixed(2)+'%':'—';
const tone=(n:number|null|undefined)=>n&&n>0?'up':n&&n<0?'down':'flat';

function Sparkline({values,base,label}:{values:number[];base:number;label:string}){
 if(values.length<2)return <span aria-hidden="true">—</span>;
 const {reference,lines}=sparklineSegments(values,base);
 return <>
  <svg viewBox="0 0 72 24" aria-hidden="true" focusable="false">
   <line x1="1" x2="71" y1={reference} y2={reference} className="hot-spark-base"/>
   {[true,false].map(above=><path key={Number(above)} className={above?'hot-up':'hot-down'}
    d={lines.filter(line=>line.above===above).map(({a,b})=>`M${a.x},${a.y}L${b.x},${b.y}`).join(' ')}/>)}
  </svg>
  <small>{label}</small>
 </>;
}

export function HotStockRanking({snapshot,loading,query,onPick}:{
 snapshot:TodaySnapshot|null;loading:boolean;query:string;onPick:(symbol:string)=>void;
}){
 const [ranking,setRanking]=useState<HotRanking>('strong');
 const [showAll,setShowAll]=useState(false);
 const [visible,setVisible]=useState(new Set<string>());
 const listRef=useRef<HTMLOListElement>(null);
 const [trends,setTrends]=useState<{date:string;key:string;rows:Map<string,HotTrendRow>;settled?:string}>();
 const [retry,setRetry]=useState(0);
 const [history,setHistory]=useState<{key:string;rows:Map<string,HotHistory>|null}>();
 const [minutes,setMinutes]=useState<{date:string;rows:Map<string,number[]>}>();
 const strip=useScrollStrip<HTMLDivElement>(ranking);
 const date=snapshot?.quoteDate||snapshot?.date||'';
 const generation=snapshot?.generationId||'';
 const key=generation+':'+date;
 const monthly=ranking==='monthHigh'||ranking==='monthLow';
 useEffect(()=>{
  if(!date||!generation||!monthly)return;
  let active=true;
  void hotHistory(key,date).then(
   rows=>{if(active)setHistory({key,rows});},
   ()=>{if(active)setHistory({key,rows:null});},
  );
  return()=>{active=false;};
 },[date,generation,key,monthly,retry]);
 useEffect(()=>{
  if(!date)return;
  let active=true;
  void cachedIntradayForDay(date).then(rows=>{if(active)setMinutes({date,rows});});
  return()=>{active=false;};
 },[date]);
 const daily=history?.key===key?history.rows:retained?.key===key?retained.rows:undefined;
 const intraday=minutes?.date===date?minutes.rows:undefined;
 const rankRows=useMemo(()=>rankHotStocks(snapshot,ranking,daily??emptyHistory,query),[snapshot,ranking,daily,query]);
 const rows=rankRows.slice(0,showAll?undefined:initialLimit);
 const rowKeys=rows.map(row=>resultStockKey(row.quote)).join(',');
 useEffect(()=>{
  const targets=listRef.current?.querySelectorAll<HTMLElement>('[data-hot-stock]');
  if(!showAll||!targets||typeof IntersectionObserver!=='function')return;
  const observer=new IntersectionObserver(entries=>{
   const keys=entries.filter(entry=>entry.isIntersecting).flatMap(entry=>{
    const id=(entry.target as HTMLElement).dataset.hotStock;return id?[id]:[];
   });
   if(keys.length)setVisible(previous=>{
    if(keys.every(id=>previous.has(id)))return previous;
    return new Set([...previous,...keys]);
   });
  },{rootMargin:'200px'});
  targets.forEach(node=>observer.observe(node));
  return()=>observer.disconnect();
 },[rowKeys,showAll]);
 const requested=rows.flatMap((row,index)=>{
  const id=resultStockKey(row.quote);
  return index<initialLimit||visible.has(id)?[id]:[];
 }).join(',');
 useEffect(()=>{
  if(!date||!generation||!requested)return;
  let active=true;
  setTrends({date,key,rows:cachedHotTrends(generation,date)});
  void loadHotTrends(generation,date,requested.split(','),
   rows=>setTrends({date,key,rows}),()=>active).finally(()=>{
    if(active)setTrends({date,key,rows:cachedHotTrends(generation,date),settled:requested});
   });
  return()=>{active=false;};
 },[date,generation,key,requested]);
 const resolved=trends?.key===key?trends.rows:undefined;
 const trendReady=trends?.key===key&&trends.settled===requested;
 const industries=useMemo(()=>{
  const map=new Map<string,string>();
  for(const sector of snapshot?.sectorRanking??snapshot?.sectors??[]){
   for(const member of sector.members){
    const id=resultStockKey(member);
    if(!map.has(id))map.set(id,sector.name.replace(/[｜|]/g,'-'));
   }
  }
  return map;
 },[snapshot?.sectorRanking,snapshot?.sectors]);
 const chartRows=rows.map(row=>{
  const id=resultStockKey(row.quote),publication=resolved?.get(id);
  return {...row,id,publication,chart:selectHotSparkline(row.quote,intraday?.get(id),publication,row.series)};
 });
 const hasIntraday=chartRows.some(row=>row.chart?.kind==='intraday');
 const hasDaily=chartRows.some(row=>row.chart?.kind==='daily');
 const noCalendar=monthly&&snapshot!==null&&!snapshot.calendarByMarket&&snapshot.calendar.length<21&&snapshot.shardCount===0;
 const notice=!snapshot&&loading?'正在讀取收盤行情…':!snapshot?'收盤行情暫未取得。':
  monthly&&(daily===undefined||noCalendar&&loading)?'正在讀取日 K 分片…':
  monthly&&(daily===null||noCalendar)?'這個交易日的日 K 或交易日曆暫未取得。':
  !rows.length&&!loading?'目前無符合條件的股票':'';
 return <section className="hot-ranking" aria-label="熱股排行">
  <header className="hot-title">
   <h2>熱股排行</h2>
   <span>{date&&<time dateTime={date}>{date} 收盤</time>}
    {hasIntraday&&' · 當日走勢'}{hasDaily&&' · 近20日走勢'}</span>
  </header>
  <div className="hot-tabs" ref={strip} role="group" aria-label="熱股排行分類">
   {hotRankingTabs.map(([id,label])=><button key={id} type="button" aria-pressed={ranking===id}
    onClick={()=>{setRanking(id);setShowAll(false);setVisible(new Set());}}>{label}</button>)}
  </div>
  {notice&&<p className="hot-note" role="status">{notice}</p>}
  {monthly&&daily===null&&<button type="button" className="hot-more" onClick={()=>{setHistory(undefined);setRetry(n=>n+1);}}>重讀日 K</button>}
  {!!rows.length&&<ol ref={listRef} className="hot-rows">{chartRows.map(({quote,id,limit,chart,publication,change20},index)=>{
   const {symbol,name,close,pct}=quote,delta=officialQuoteChange(quote);
   const industry=hotIndustryLabel(industries.get(id),publication?.industry);
   return <li key={id} data-hot-stock={id}><button className="hot-row" type="button" onClick={()=>{
    selectStockPool(rankRows.map(row=>row.quote.symbol),'熱股排行');onPick(symbol);
   }}>
    <span className="hot-rank">{index+1}</span>
    <span className="hot-identity"><strong>{name}</strong><small title={industry||undefined}>{symbol}{industry&&<> · <span>{industry}</span></>}</small></span>
    <span className="hot-quote" data-tone={tone(pct??delta)}>
     <strong data-limit={limit??undefined}>{formatPrice(close,symbol)}</strong>
     <small>{delta===null?'—':(delta>0?'▲':delta<0?'▼':'')+number(Math.abs(delta),2)} · {percent(pct)}</small>
     {ranking==='volume'&&<small className="hot-metric">{number(quote.shares!/1000,3)} 張</small>}
     {ranking==='turnover'&&<small className="hot-metric">{number(quote.turnover!/1e8,2)} 億</small>}
     {monthly&&<small className="hot-metric" data-tone={tone(change20)}>近20日 {percent(change20)}</small>}
    </span>
    <span className="hot-trend">{chart?<Sparkline {...chart}/>:
     !trendReady||index>=initialLimit&&!visible.has(id)?<span className="hot-spark-loading" aria-label="走勢載入中"/>:
      <span className="hot-spark-missing">暫無走勢</span>}</span>
   </button></li>;
  })}</ol>}
  {rankRows.length>initialLimit&&<button className="hot-more" type="button" onClick={()=>setShowAll(value=>!value)}>
   {showAll?'收合至前 30 檔':`顯示全部（${rankRows.length} 檔）`}
  </button>}
 </section>;
}
