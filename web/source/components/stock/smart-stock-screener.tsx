'use client';
import {loadMaCrossScreen} from '@/lib/ma-cross-screen-client';
import {parseTdccScreenSummary,TDCC_SCREEN_PENDING,type TdccScreenSummary} from '@/lib/tdcc-screen-summary';
import {focusPresets} from '@/lib/focus-health';
import {rememberHealthDaily} from './holding-health';
import {useDetailPriority,backgroundController} from '@/lib/stock-detail-priority';
import {isRequestAbort,withRequestTimeout} from '@/lib/request-timeout';
import {readApiJson} from '@/lib/client-api-error';
import {useMarketSession,selectStockPool,writeMarketSession} from '@/lib/market-session';
import {createPortal} from 'react-dom';
import {useEffect,useMemo,useState,useRef} from 'react';
import {useNasAnalytics} from '@/lib/nas-analytics-client';
import {marketCount,suggestRelaxation} from '@/lib/screen-feedback';
import {mergeScreenMetric,resultStatus,screenConflicts,missingMarkets,normalizeDailyScreenRecords,relativeStrengthDates,screenSymbol,smartConditions,smartStockFacts,type Condition,type ScreenMetric} from '@/lib/smart-stock-screen';
import {SCREEN_REVISION,activeScreenPool,mergeScreenDays,metricsFromMarketDays,revenueScreenMetrics,type MarketDay,type ScreenRevenue} from '@/lib/screen-batch-model';
import {strengthPosition,validBenchmark,type MarketBenchmark} from '@/lib/market-strength';
import {screenDisk} from '@/lib/nas-analytics-disk';
import {loadCanonicalMetrics,readCanonicalMetric,type CanonicalMetric} from '@/lib/canonical-screen-history';
import {parseMarketDay} from '@/lib/screen-day-parser';
import {cachedIntraday,requestIntraday,clearIntradayCache,setIntradayCacheVersion,minuteScreenCache} from '@/lib/intraday-client-cache';
import {doubleBurger} from '@/lib/intraday-candles';
import {mergeFinancialRows,cachedFinancialScreen,currentFinancialScreen,requestFinancialScreen,type FinancialScreenSnapshot} from '@/lib/financial-screen-client';
import {cashFountainDescription,threeRatesStrategyDescription,type FinancialMarket} from '@/lib/financial-report';
import {formatPrice} from '@/lib/price-format';
import {PriceLimitBadge} from './price-limit-badge';
import {StrategySelection,signatureConditions} from './strategy-selection';
import {ScreenIndustryStrip,ScreenQuoteFilters,useScreenIndustry,useScreenResultFilters} from './screen-result-filters';
import {latestResultQuotes,passesResultQuoteFilters,resultStockKey,screenResultIndustry} from '@/lib/screen-result-filters';
import './smart-stock.css';
const emptyIndustries:Record<string,string>={};
type DailyCache={industries?:Record<string,string>;benchmark?:MarketBenchmark|null;officialIndex?:{date:string;close:number;changePercent:number}|null;key:string;generationId:string;asOf:string;r2Available:boolean;records:Record<string,ScreenMetric>;minHistoryDays:number;maxHistoryDays:number};
type Cache={daily?:DailyCache;revision:string;generation:string;metrics:Record<string,ScreenMetric>;days:MarketDay[];revenues:ScreenRevenue[];historyWindow?:number};
let retained:Cache|null=null;
type ResultStock=ReturnType<typeof smartStockFacts>[number];
const conditionById=new Map(smartConditions.map(entry=>[entry[0],entry]));
const shortCondition:Partial<Record<Condition,string>>={
 aligned:'均線多頭排列',volume:'成交量大增',red:'今日紅 K',trustTurn:'投信剛轉買',
 participation:'法人佔量 > 10%',high20:'20 日新高',revenueHigh:'營收近一年新高',
};
export function SmartResultRow({stock,conditions,onOpen}:{stock:ResultStock;conditions:Condition[];onOpen:()=>void}){
 const {name,symbol,market,price,pct,truth}=stock;
 const change=typeof pct==='number'&&Number.isFinite(pct)?pct:null;
 return <button type="button" onClick={onOpen}>
  <span className="smart-result-identity">
   <span className="smart-result-name">
    <b>{name}</b><span>{symbol}</span><PriceLimitBadge quote={{symbol,close:price,pct:change}}/>
   </span>
   <span className="smart-match-tags">
    <span>{market==='TPEx'?'上櫃':'上市'}</span>
    {conditions.map(id=>{
     const condition=conditionById.get(id);
     return truth[id]&&condition?<i key={id} title={condition[1]} data-signature={condition[2]==='獨家戰法'}>
      {shortCondition[id]??condition[1]}
     </i>:null;
    })}
   </span>
  </span>
  <span className="smart-result-price">
   <strong>{formatPrice(price,symbol)}</strong>
   <span className={change===null||change===0?'':change>0?'matrix-buy':'matrix-sell'}>
    {change===null?'—':(change>0?'+':'')+change.toFixed(2)+'%'}
   </span>
  </span>
 </button>;
}

export function SmartStockScreener({onPick,strategyMode=false,watch=[],onToggleWatch,query=''}:{onPick:(symbol:string)=>void;strategyMode?:boolean;watch?:string[];onToggleWatch?:(symbol:string)=>void;query?:string}){
 const detailPriority=useDetailPriority();
 const [resultFilters,dispatchResultFilter]=useScreenResultFilters();
 const quickFilterCount=Number(resultFilters.minimumLots>0)+Number(resultFilters.excludeLimitUp);
 const [diagnosticsTarget,setDiagnosticsTarget]=useState<HTMLElement|null>(null);useEffect(()=>{setDiagnosticsTarget(document.getElementById('smart-api-status'));},[]);
 const [overviewDone,setOverviewDone]=useState(''),[burgerDone,setBurgerDone]=useState(''),[edited,setEdited]=useState(false);
 const [financialDone,setFinancialDone]=useState(''),[backupDone,setBackupDone]=useState(''),[revenueDone,setRevenueDone]=useState('');
 const [canonicalProgress,setCanonicalProgress]=useState('');
 const [daily,setDaily]=useState<DailyCache|null>(null),[dailyStatus,setDailyStatus]=useState<'loading'|'available'|'absent'|'error'>('loading'),[dailyChecked,setDailyChecked]=useState(''),[historyChecked,setHistoryChecked]=useState('');
 const [burgerProgress,setBurgerProgress]=useState('');
 const batching=useRef(false);
 const [canonical,setCanonical]=useState<Record<string,CanonicalMetric>>({}),attempted=useRef(new Set<string>());useEffect(()=>{let active=true;const refresh=()=>!batching.current&&void loadCanonicalMetrics().then(m=>{if(active)setCanonical(old=>({...old,...m}));});refresh();window.addEventListener('stock-lens-canonical-tech',refresh);return()=>{active=false;window.removeEventListener('stock-lens-canonical-tech',refresh);};},[]);
 const historyLoaded=useRef({generation:'',window:0,retry:0});
 const data=useNasAnalytics(),generation=data.snapshot?.generationId||'',[savedSelection,setSelected]=useMarketSession<Condition[]>('smart-conditions',[]),[base,setBase]=useState<Record<string,ScreenMetric>>({}),[days,setDays]=useState<MarketDay[]>([]),[revenues,setRevenues]=useState<ScreenRevenue[]>([]),[ready,setReady]=useState(false),[savedOpened,setOpened]=useMarketSession('smart-open',true),[progress,setProgress]=useState(''),[errors,setErrors]=useState<string[]>([]),[limit,setLimit]=useMarketSession('smart-limit',50),[retry,setRetry]=useState(0),current=useRef({base,days,revenues});current.current={base,days,revenues};
 const selected=useMemo(()=>strategyMode?signatureConditions:[...new Set(savedSelection.filter(condition=>smartConditions.some(([key])=>key===condition)))],[strategyMode,savedSelection]),opened=strategyMode||savedOpened;
 const requestKey=generation+':'+retry;
 const conflicts=screenConflicts(selected);
 const active=!strategyMode&&selected.length>0&&!conflicts.length;
 const run=opened||active;
 const tdccSelected=selected.includes('tdccDistribution');
 const [tdccRead,setTdccRead]=useState<{retry:number;value:TdccScreenSummary|null}|null>(null);
 const tdcc=tdccRead?.retry===retry?tdccRead.value:null;
 const tdccWaiting=tdccSelected&&tdccRead?.retry!==retry;
 useEffect(()=>{
  if(!tdccSelected||detailPriority||tdccRead?.retry===retry)return;
  const controller=backgroundController();
  void withRequestTimeout(6500,async signal=>{
   const response=await fetch('/api/tdcc-summary',{signal});
   return response.ok?parseTdccScreenSummary(await response.json()):null;
  },controller.signal).catch(()=>null).then(value=>{
   if(!controller.signal.aborted)setTdccRead({retry,value});
  });
  return()=>controller.abort();
 },[tdccSelected,detailPriority,retry,tdccRead?.retry]);
 // Keep showing explicitly labeled results for other selected conditions while TDCC is unavailable.
 const waitingForTdccOnly=tdccSelected&&!tdcc&&selected.length===1;
 const evaluatedConditions=useMemo(()=>tdccSelected&&!tdcc?selected.filter(c=>c!=='tdccDistribution'):selected,
  [tdccSelected,tdcc,selected]);
 useEffect(()=>{let canceled=false;setReady(false);void(async()=>{const cached=retained||await screenDisk<Cache>();if(!canceled){if(cached?.generation===generation&&cached?.revision===SCREEN_REVISION&&cached.metrics&&typeof cached.metrics==='object'){setBase(Object.fromEntries(Object.entries(cached.metrics).filter(([,row])=>!!row)));setDaily(cached.daily??null);setDays(Array.isArray(cached.days)?cached.days.filter(day=>day&&Array.isArray(day.stocks)):[]);setRevenues(Array.isArray(cached.revenues)?cached.revenues.filter(Boolean):[]);if(cached.generation===generation&&cached.revision===SCREEN_REVISION)historyLoaded.current={generation,window:cached.historyWindow||0,retry};}else{setBase({});setDaily(null);setDays([]);setRevenues([]);}setReady(true);}})();return()=>{canceled=true;};},[generation]);
 // Independent R2-only read: official valuation/revenue endpoints cannot delay technical selection.
 useEffect(()=>{if(!ready||!generation||detailPriority)return;const controller=backgroundController();setDailyStatus('loading');setDailyChecked('');void(async()=>{try{const value=await withRequestTimeout(6000,signal=>fetch('/api/today-dashboard?screen=daily&refresh=1',{cache:'no-store',signal}).then(readApiJson),controller.signal);if(controller.signal.aborted)return;const records=normalizeDailyScreenRecords(value.records),r2Available=Object.keys(records).length>0;rememberHealthDaily(value.generationId,records);setDaily(old=>{
 if(old&&old.generationId===value.generationId&&old.asOf===value.asOf){
  const combined={...old.records};
  for(const [key,row] of Object.entries(records))combined[key]=mergeScreenMetric(combined[key],row);
  return {...old,...value,records:combined,r2Available:Object.keys(combined).length>0};
 }
 return {...value,records,r2Available};
});setDailyStatus(r2Available?'available':'absent');setDailyChecked(`${generation}:${retry}`);if(value.r2Available)setCanonicalProgress('');}catch(error){if(!controller.signal.aborted){setDailyStatus('error');setDailyChecked(`${generation}:${retry}`);setErrors(old=>[...new Set([...old,(error as Error).message])]);}}})();return()=>controller.abort();},[ready,generation,retry,detailPriority]);
 // Fetch total tables ahead of checkbox interaction. Never request individual stock IDs.
 useEffect(()=>{if(strategyMode||!ready||!generation||detailPriority)return;setOverviewDone('');const controller=backgroundController();void(async()=>{try{const value=await withRequestTimeout(18000,signal=>fetch('/api/today-dashboard?screen=overview',{cache:'no-store',signal}).then(readApiJson),controller.signal);if(controller.signal.aborted)return;setBase(old=>{const next={...old};for(const r of (Array.isArray(value?.records)?value.records:[]).filter((row:any)=>row?.symbol))next[r.market+':'+r.symbol]=mergeScreenMetric(next[r.market+':'+r.symbol],r);return next;});setErrors((Array.isArray(value?.errors)?value.errors:[]).filter(Boolean).map((e:any)=>`${e.dataset||''} ${e.market||''} ${e.errorCode}`));}catch(e){if(!controller.signal.aborted&&!isRequestAbort(e))setErrors(old=>[...old,e instanceof Error?e.message:'SCREEN_OVERVIEW_UNAVAILABLE']);}finally{if(!controller.signal.aborted)setOverviewDone(requestKey);}})();return()=>controller.abort();},[ready,generation,retry,detailPriority,strategyMode]);
 const [financials,setFinancials]=useState<Partial<Record<FinancialMarket,FinancialScreenSnapshot>>>(()=> {
  const available:Partial<Record<FinancialMarket,FinancialScreenSnapshot>>={};
  for(const market of ['TWSE','TPEx'] as const){
   const snapshot=currentFinancialScreen(market);
   if(snapshot)available[market]=snapshot;
  }
  return available;
 });
 const [financialLoading,setFinancialLoading]=useState(false),[financialChecked,setFinancialChecked]=useState(false);
 const financialRetry=useRef(0);
 useEffect(()=>{
  if(!run||detailPriority||!generation)return;
  let active=true;
  setFinancialLoading(true);setFinancialChecked(false);
  const refresh=financialRetry.current!==retry;
  financialRetry.current=retry;
  const apply=(market:FinancialMarket,snapshot:FinancialScreenSnapshot|undefined)=>{
   if(active&&snapshot)setFinancials(old=>({...old,[market]:snapshot}));
  };
  void Promise.allSettled((['TWSE','TPEx'] as const).map(async market=>{
   apply(market,await cachedFinancialScreen(market));
   apply(market,await requestFinancialScreen(market,refresh));
  })).then(()=>{if(active){setFinancialLoading(false);setFinancialChecked(true);setFinancialDone(requestKey);}});
  return()=>{active=false;};
 },[run,detailPriority,retry,generation]);
 const relativeSelected=selected.includes('relativeStrength');
 const quoteDate=data.snapshot?.quoteDate||data.snapshot?.date||'';
 const [crossResult,setCrossResult]=useState<{key:string;value:Awaited<ReturnType<typeof loadMaCrossScreen>>|null}|null>(null);
 const crossKey=requestKey+':'+quoteDate;
 const crossPage=crossResult?.key===crossKey?crossResult.value:null;
 const currentDaily=daily;
 const industries=currentDaily?.industries??emptyIndustries;
 const resultQuotes=useMemo(()=>latestResultQuotes(data.snapshot),[data.snapshot]);
 const targetDate=quoteDate>(currentDaily?.asOf||'')?quoteDate:currentDaily?.asOf||quoteDate;
 const dayMetrics=useMemo(()=>{
  const byDay=new Map<string,MarketDay>();
  for(const q of data.snapshot?.quotes??[]){
   if(!q.date||q.close==null||q.close<=0)continue;
   const key=q.market+':'+q.date;
   if(!byDay.has(key))byDay.set(key,{market:q.market,date:q.date,source:'R2 latest',stocks:[]});
   byDay.get(key)!.stocks.push({market:q.market,symbol:screenSymbol(q.symbol),date:q.date,open:q.open??null,
    high:q.high??null,low:q.low??null,volume:q.shares??null,close:q.close});
  }
  return metricsFromMarketDays(mergeScreenDays(days,[...byDay.values()]));
 },[days,data.snapshot?.quotes]);
 const metrics=useMemo(()=>{
  const all={...base};
  for(const layer of [dayMetrics,canonical,currentDaily?.records??{},crossPage?.records??{}]){
   for(const [key,row] of Object.entries(layer))all[key]=mergeScreenMetric(all[key],row);
  }
  for(const batch of Object.values(financials))for(const financial of batch.records){
   const {market,symbol,period,revenueMonth,revenue,mom,yoy,revenueGrowthMonths,revenueGrowing,revenueHigh12,cashFlow}=financial;
   const key=market+':'+symbol;
   all[key]=mergeScreenMetric(all[key],{market,symbol,...(period!=null?{financial:{...financial,period}}:{}),
    ...(cashFlow?{cashFlow}:{}),...(revenueMonth?{revenueMonth,revenue,mom,yoy,revenueGrowthMonths,revenueGrowing,revenueHigh12}:{})});
  }
  return revenueScreenMetrics(all,revenues);
 },[base,dayMetrics,canonical,currentDaily,crossPage,financials,revenues]);
 const strengthMetrics=metrics;
 const comparisonKey=useMemo(()=>relativeSelected?relativeStrengthDates(strengthMetrics,targetDate,
  data.snapshot?.calendar??[],data.snapshot?.quotes??[]).join(','):'',[relativeSelected,strengthMetrics,targetDate,data.snapshot?.calendar,data.snapshot?.quotes]);
 const [indexDone,setIndexDone]=useState('');
 const indexKey=requestKey+':'+comparisonKey;
 const comparisonDates=comparisonKey.split(',').filter(Boolean);
 const benchmarkDate=comparisonDates[0]||'';
 const official=currentDaily?.officialIndex;
 const [indexResult,setIndexResult]=useState<{date:string;value:MarketBenchmark|null}|null>(null);
 const publishedIndex=currentDaily?.benchmark;
 const benchmark=[publishedIndex,indexResult?.date===benchmarkDate?indexResult.value:null]
  .filter((value):value is MarketBenchmark=>!!value&&comparisonDates.includes(value.date)&&validBenchmark(value,value.date))
  .sort((a,b)=>b.date.localeCompare(a.date))[0]??null;
 const indexPosition=benchmark?strengthPosition(benchmark):null;
 useEffect(()=>{
  if(!run||!relativeSelected||detailPriority||!benchmarkDate||validBenchmark(publishedIndex,benchmarkDate))return;
  setIndexDone('');
  const controller=backgroundController();
  void (async()=>{
   const dates=comparisonKey.split(',');
   const saved=await Promise.all(dates.map(date=>screenDisk<MarketBenchmark>(undefined,`taiex:${date}`)));
   if(controller.signal.aborted)return;
   const cached=saved.find((value,index)=>validBenchmark(value,dates[index])&&
    (!official||official.date!==value.date||value.close===official.close&&value.changePercent===official.changePercent))??null;
   if(cached){setIndexResult({date:benchmarkDate,value:cached});if(cached.date===benchmarkDate)return;}
   try{
    const params=new URLSearchParams({screen:'benchmark',dates:benchmarkDate});
    const data=await withRequestTimeout(12000,signal=>fetch('/api/today-dashboard?'+params,{signal}).then(readApiJson),controller.signal);
    if(controller.signal.aborted)return;
    const value=data?.benchmark as MarketBenchmark|null;
    const accepted=value&&dates.includes(value.date)&&validBenchmark(value,value.date)?value:null;
    if(accepted)void screenDisk(accepted,`taiex:${accepted.date}`);
    setIndexResult({date:benchmarkDate,value:accepted??cached});
   }catch{if(!controller.signal.aborted)setIndexResult({date:benchmarkDate,value:cached});}
  })().finally(()=>{if(!controller.signal.aborted)setIndexDone(indexKey);});
  return()=>controller.abort();
 },[run,indexKey,relativeSelected,detailPriority,benchmarkDate,comparisonKey,currentDaily?.r2Available,publishedIndex,official,retry]);
 const benchmarkStatus=benchmark&&indexPosition?`${benchmark.date}${benchmark.date<targetDate?'（最近共同交易日）':''} 大盤位階 ${indexPosition.tier}/3：${indexPosition.lines.length?'站上 '+indexPosition.lines.join('/')+' 日線':'跌破 5/10/20 日線'} → ${indexPosition.tier===3?'比較月線乖離與當日漲跌幅':indexPosition.tier===0?'篩選站上 5 日線的強勢股':'篩選位階更高且站上 5 日線的股票'}`:
  indexResult?.date===benchmarkDate||(!benchmarkDate&&dailyChecked===generation+':'+retry)?'尚無共同交易日的大盤與個股均線資料':'讀取大盤日線基準中';
 const financialFilters=selected.some(c=>['threeRatesUp','cashFountain','yoy','yoy50','growing','revenueHigh'].includes(c));
 useEffect(()=>{if(!ready||!generation)return;const timer=setTimeout(()=>{retained={revision:SCREEN_REVISION,generation,metrics:base,days,revenues,historyWindow:historyLoaded.current.window,daily:daily||undefined};void screenDisk(retained);},250);return()=>clearTimeout(timer);},[ready,generation,base,days,revenues,daily]);
 // Supplemental tables enrich the admitted universe. They never add a second universe.
 const screenStocks=useMemo(()=>{
  const map=new Map(data.stocks.map(s=>[s.market+':'+screenSymbol(s.symbol),{...s,symbol:screenSymbol(s.symbol)}]));
  const target=marketCount(data.snapshot?.masterCount,Infinity);
  for(const q of data.snapshot?.quotes??[]){
   const symbol=screenSymbol(q.symbol),key=q.market+':'+symbol;
   if(map.size>=target)break;
   if(/^[1-9]\d{3}$/.test(symbol)&&!map.has(key))map.set(key,{market:q.market,symbol,name:q.name,days:[]});
  }
  return [...map.values()];
 },[data.stocks,data.snapshot]);
 const snapshot=useMemo(()=>data.snapshot?{...data.snapshot,quotes:data.snapshot.quotes.map(q=>{const m=base[q.market+':'+q.symbol];return m?.date===q.date?{...q,open:m.open??q.open,high:m.high??q.high,low:m.low??q.low}:q;})}:null,[data.snapshot,base]),pool=useMemo(()=>activeScreenPool(snapshot,data.stocks,canonical,300),[snapshot,data.stocks,canonical]),facts=useMemo(()=>smartStockFacts(snapshot,screenStocks,metrics,evaluatedConditions,benchmark,strengthMetrics,tdcc),[snapshot,screenStocks,metrics,evaluatedConditions,benchmark,strengthMetrics,tdcc]),matches=useMemo(()=>facts.filter(r=>!waitingForTdccOnly&&r.matches).sort((a,b)=>relativeSelected&&a.relative&&b.relative?
  b.relative.tier-a.relative.tier||b.relative.bias-a.relative.bias||(b.pct??-Infinity)-(a.pct??-Infinity)||a.symbol.localeCompare(b.symbol):
  Number(pool.has(b.market+':'+b.symbol))-Number(pool.has(a.market+':'+a.symbol))||Math.abs(b.amount||0)-Math.abs(a.amount||0)),[facts,pool,relativeSelected,waitingForTdccOnly]),unknown=facts.filter(r=>r.unknown.length);
 const crossSelected=selected.filter(c=>c==='maCross20'||c==='maCross60');
 const crossPending=active&&!!generation&&!!quoteDate&&crossSelected.length>0&&crossResult?.key!==crossKey;
 const crossFailed=crossSelected.length>0&&crossResult?.key===crossKey&&!crossPage;
 useEffect(()=>{
  if(!crossPending||detailPriority)return;
  const controller=backgroundController();
  void loadMaCrossScreen(controller.signal,retry>0).catch(()=>null).then(value=>{
   if(!controller.signal.aborted)setCrossResult({key:crossKey,value:value?.asOf===quoteDate?value:null});
  });
  return()=>controller.abort();
 },[crossPending,detailPriority,crossKey,quoteDate,retry]);
 const technical=selected.filter(c=>c==='relativeStrength'||smartConditions.some(([id,,group])=>id===c&&group==='技術'&&c!=='strong'&&c!=='limit'&&c!=='maCross20'&&c!=='maCross60'));
 const needTech=active&&technical.length>0;
 const dateKey=(snapshot?.calendar??[]).filter(d=>d<=quoteDate).slice(-21).reverse().join(',');
 const historyTarget=technical.some(c=>c==='macdTurn'||c==='macdBull')?60:21;
 const historyKey=requestKey+':'+historyTarget;
 const missingDaily=needTech?facts.filter(row=>technical.some(c=>c==='relativeStrength'
  ? !strengthPosition(strengthMetrics[row.market+':'+row.symbol]??{})||row.truth.ma20===undefined||!!benchmark&&row.truth.relativeStrength===undefined
  :row.truth[c]===undefined)).map(row=>row.market+':'+row.symbol):[];
 const historyPending=!!missingDaily.length&&dailyChecked===requestKey&&historyChecked!==historyKey;
  useEffect(()=>{if(strategyMode||!ready||!generation||!historyPending||detailPriority)return;const controller=backgroundController();let canceled=false;if(historyLoaded.current.generation!==generation||historyLoaded.current.retry!==retry)historyLoaded.current={generation,window:0,retry};void(async()=>{try{for(const window of [historyTarget]){if(historyLoaded.current.window>=window)continue;const query=new URLSearchParams({screen:'history',window:String(window),...(retry?{refresh:'1'}:{})}),value=await withRequestTimeout(24000,signal=>fetch('/api/today-dashboard?'+query,{cache:'no-store',signal}).then(readApiJson),controller.signal);if(canceled)return;historyLoaded.current={generation,window,retry};
 const grouped=new Map<string,MarketDay>();for(const stock of value.series||[])for(const bar of stock.bars||[]){const [date,close,volume,high]=bar,key=stock.market+':'+date;if(!grouped.has(key))grouped.set(key,{market:stock.market,date,source:'R2 historical generation',stocks:[]});grouped.get(key)!.stocks.push({symbol:stock.symbol,market:stock.market,date,close,volume,high,open:null,low:null});}
 setDays(old=>mergeScreenDays(old,[...grouped.values()]));setBase(old=>{const next={...old};for(const r of (Array.isArray(value?.records)?value.records:[]).filter((row:any)=>row?.symbol))next[r.market+':'+r.symbol]=mergeScreenMetric(next[r.market+':'+r.symbol],r);return next;});setProgress(`R2 歷史 ${value.availableDates?.length||0} 個交易日 · 不足 N 日不計 N 日均線／均量`);if(value.errors?.length)setErrors(old=>[...new Set([...old,...value.errors.map((e:any)=>`${e.date||''} ${e.errorCode}`)])]);
 // Optional browser-only whole-market supplement. This never blocks R2 results and never sends stock IDs.
 if(needTech&&window===21&&(value.availableDates?.length||0)<21){const missing=dateKey.split(',').filter(d=>d&&!(value.availableDates||[]).includes(d)).slice(0,2);for(const date of missing){const replies=await Promise.allSettled((['TWSE','TPEx'] as const).map(async market=>{const url=market==='TWSE'?`https://www.twse.com.tw/exchangeReport/MI_INDEX?date=${date.replace(/-/g,'')}&type=ALLBUT0999&response=json`:`https://www.tpex.org.tw/www/zh-tw/afterTrading/otc?date=${date.replace(/-/g,'/')}&type=EW&id=&response=json`,r=await withRequestTimeout(2500,signal=>fetch(url,{credentials:'omit',cache:'no-store',signal}),controller.signal);if(!r.ok)throw Error('BROWSER_BATCH_HTTP_'+r.status);return parseMarketDay(await r.json(),market,date,url);}));if(canceled)return;const found=replies.flatMap(r=>r.status==='fulfilled'?[r.value]:[]);if(found.length)setDays(old=>mergeScreenDays(old,found));for(const reply of replies)if(reply.status==='rejected')setErrors(old=>[...new Set([...old,`${date} 瀏覽器批次補充不可用，保留 R2 已算結果`])]);}}
 }}catch(e){if(!canceled&&!controller.signal.aborted&&!isRequestAbort(e))setErrors(old=>[...old,e instanceof Error?e.message:'R2_HISTORY_UNAVAILABLE']);}finally{if(!canceled&&!controller.signal.aborted)setHistoryChecked(historyKey);}})();return()=>{canceled=true;controller.abort();};},[ready,generation,historyPending,dateKey,needTech,retry,detailPriority,dailyChecked,dailyStatus,historyTarget,historyKey,strategyMode]);

 const [queueDone,setQueueDone]=useState('');
 const queueKey=[historyKey,technical.join(','),screenStocks.length,benchmark?.date].join('|');
 const queuePending=historyChecked===historyKey&&queueDone!==queueKey&&missingDaily.some(id=>!attempted.current.has(id));
 const financialReadyForQueue=!financialFilters||financialDone===requestKey&&!financialLoading;
 const missingRef=useRef(missingDaily);
 missingRef.current=missingDaily;
 useEffect(()=>{attempted.current.clear();setCanonicalProgress('');},[generation,retry]);
 useEffect(()=>{
  if(!queuePending||detailPriority||data.loading||dailyChecked!==requestKey||!financialReadyForQueue)return;
  const controller=backgroundController(),{signal}=controller;
  const ids=missingRef.current.filter(id=>!attempted.current.has(id));
  batching.current=true;
  const completed:Record<string,CanonicalMetric>={},processed:string[]=[];
  let done=0,limited=false;
  const report=()=>setCanonicalProgress(done?'日線補讀 '+done+' / '+ids.length+' 檔':'日線補讀中…');
  report();
  async function read(key:string){
   const [market,symbol]=key.split(':') as ['TWSE'|'TPEx',string];
   try{
    const value=await withRequestTimeout(16000,s=>readCanonicalMetric(symbol,market,s),signal);
    if(!signal.aborted)completed[key]=value;
   }catch(error){
    if(signal.aborted)return;
    if(/429|RATE_BUDGET|COOLDOWN/.test(String(error))){
     limited=true;
     setErrors(old=>[...new Set([...old,'日線補讀已達來源限額'])]);
    }
   }
   if(!signal.aborted){processed.push(key);if(++done%25===0)report();}
  }
  void (async()=>{
   for(let i=0;i<ids.length&&!signal.aborted&&!limited;i+=3){
    await Promise.all(ids.slice(i,i+3).map(read));
   }
   if(signal.aborted)return;
   for(const key of processed)attempted.current.add(key);
   setCanonical(old=>({...old,...completed}));
   setQueueDone(queueKey);
  })();
  return()=>{batching.current=false;controller.abort();};
 },[queuePending,queueKey,financialReadyForQueue,detailPriority,data.loading,dailyChecked,requestKey]);

 const financialReady=financialChecked&&!financialLoading&&financialDone===requestKey;
 const checkMarkets=active&&financialReady&&!data.loading&&overviewDone===requestKey;
 const backupKey=requestKey+':'+data.stocks.length+':'+(snapshot?.quotes.length??0);
 const backupPending=checkMarkets&&selected.includes('threeRatesUp')&&backupDone!==backupKey;
 const latestFacts=useRef(facts);
 latestFacts.current=facts;
 useEffect(()=>{
  if(!backupPending||detailPriority)return;
  const controller=backgroundController();
  void Promise.allSettled(missingMarkets(latestFacts.current,['threeRatesUp']).map(async market=>{
   const data=await withRequestTimeout(20000,signal=>fetch('/api/today-dashboard?screen=financial-backup&financialMarket='+market,{signal}).then(readApiJson),controller.signal);
   if(controller.signal.aborted||data.market!==market||!Array.isArray(data.records))return;
   setFinancials(old=>{
    const prior=old[market];
    const rows=new Map(prior?.records.map(row=>[row.symbol,row]));
    for(const row of data.records){
     if(row?.market!==market||!Number.isInteger(row.period))continue;
     const primary=rows.get(row.symbol);
     rows.set(row.symbol,primary?mergeFinancialRows(row,primary):row);
    }
    return {...old,[market]:{readAt:Date.now(),generationId:null,...prior,records:[...rows.values()]}};
   });
  })).then(()=>{if(!controller.signal.aborted)setBackupDone(backupKey);});
  return()=>controller.abort();
 },[backupPending,backupKey,detailPriority]);

 const revenueConditions=selected.filter(c=>c==='revenueHigh'||c==='growing'||c==='yoy'||c==='yoy50');
 const revenueKey=backupKey+':'+revenueConditions.join(',');
 const revenuePending=checkMarkets&&revenueConditions.length>0&&revenueDone!==revenueKey;
 useEffect(()=>{
  if(!revenuePending||detailPriority)return;
  const controller=backgroundController();
  const rows=latestFacts.current;
  const work=missingMarkets(rows,revenueConditions).map(async market=>{
   const months=new Set<string>();
   const latest=rows.filter(r=>r.market===market).map(r=>r.metrics?.revenueMonth||'').sort().at(-1)
    ||(quoteDate?new Date(Date.UTC(Number(quoteDate.slice(0,4)),Number(quoteDate.slice(5,7))-2,1)).toISOString().slice(0,7):'');
   for(const row of rows){
    const month=row.metrics?.revenueMonth||latest;
    if(row.market!==market||!month||!/^\d{4}-\d{2}$/.test(month))continue;
    const [year,m]=month.split('-').map(Number);
    if(!revenueConditions.some(c=>row.unknown.includes(c)))continue;
    if(row.metrics?.revenue==null)months.add(month);
    if(row.unknown.includes('yoy')||row.unknown.includes('yoy50'))months.add(String(year-1)+month.slice(4));
    const count=row.unknown.includes('revenueHigh')?11:row.unknown.includes('growing')?2:0;
    for(let i=1;i<=count;i++)months.add(new Date(Date.UTC(year,m-i-1,1)).toISOString().slice(0,7));
   }
   const ordered=[...months].sort().reverse();
   for(let i=0;i<ordered.length&&!controller.signal.aborted;i+=2){
    const query=new URLSearchParams({screen:'revenue-history',financialMarket:market,months:ordered.slice(i,i+2).join(',')});
    const value=await withRequestTimeout(14000,signal=>fetch('/api/today-dashboard?'+query,{signal}).then(readApiJson),controller.signal);
    if(controller.signal.aborted)return;
    const found:ScreenRevenue[]=Array.isArray(value.revenues)?value.revenues.filter((r:ScreenRevenue)=>r?.market===market&&Number.isFinite(r.revenue)):[];
    if(found.length&&ordered.slice(i,i+2).includes(latest))setBase(old=>{
     const next={...old};
     for(const row of found)if(row.month===latest){
      const key=market+':'+row.symbol;
      next[key]=mergeScreenMetric({market,symbol:row.symbol,revenueMonth:latest,revenue:row.revenue},next[key]??{market,symbol:row.symbol});
     }
     return next;
    });
    if(found.length)setRevenues(old=>[...new Map([...old,...found].map(r=>[r.market+':'+r.symbol+':'+r.month,r])).values()]);
    if(value.errors?.some((e:{errorCode:string})=>/HTTP_(401|403|429)$/.test(e.errorCode)))break;
   }
  });
  void Promise.allSettled(work).then(()=>{if(!controller.signal.aborted)setRevenueDone(revenueKey);});
  return()=>controller.abort();
 },[revenuePending,revenueKey,detailPriority]);
 const burgerCandidates=useMemo(()=>screenStocks.map(s=>s.market+':'+s.symbol).sort().join(','),[screenStocks]);
 const burgerScanDate=snapshot?.quoteDate||snapshot?.date||'',burgerRetry=useRef(retry);
 const burgerKey=String(strategyMode)+requestKey+':'+burgerScanDate+':'+burgerCandidates;
 useEffect(()=>{
  if(!ready||!run||!selected.includes('burger')||!burgerCandidates||detailPriority)return;
  setBurgerDone('');
  const controller=backgroundController(),ids=burgerCandidates.split(','),revisit=burgerRetry.current!==retry;burgerRetry.current=retry;
  const state=new Map<string,'match'|'no-match'|'unavailable'>(),reasons=new Map<string,string>();
  for(const key of ids){const m=current.current.base[key];if(m?.burgerScanDate===burgerScanDate&&m.burgerState&&!revisit){state.set(key,m.burgerState);if(m.burgerReason)reasons.set(key,m.burgerReason);}}
  const report=(phase:string)=>{if(!controller.signal.aborted)setBurgerProgress(phase+(state.size?' · 已掃描 '+state.size+' / '+ids.length:''));};
  const write=(key:string,result:ReturnType<typeof doubleBurger>|null,reason='')=>{if(controller.signal.aborted)return;const [market,symbol]=key.split(':') as ['TWSE'|'TPEx',string],status=result?.complete?(result.match?'match':'no-match'):'unavailable';state.set(key,status);if(reason)reasons.set(key,reason);const describe=(n:any)=>`MA5 ${n.ma5.toFixed(2)} (${n.slope5.toFixed(2)}%) / MA10 ${n.ma10.toFixed(2)} (${n.slope10.toFixed(2)}%)`;setBase(old=>({...old,[key]:{...old[key],symbol,market,burger:result?.complete?result.match:undefined,burgerDate:result?.date,burgerValues:result?.complete?`最新收盤 ${result.fifteen!.close.toFixed(2)} · 15分 ${describe(result.fifteen)}；60分 ${describe(result.sixty)}`:undefined,burgerScanDate,burgerState:status,burgerReason:reason||undefined}}));};
  const pause=(ms:number)=>new Promise<void>(resolve=>{const done=()=>{clearTimeout(timer);controller.signal.removeEventListener('abort',done);resolve();},timer=setTimeout(done,ms);controller.signal.addEventListener('abort',done,{once:true});if(controller.signal.aborted)done();});
  const evaluate=(fine:any,hour:any)=>{if(!fine)return null;try{return doubleBurger(fine,hour||undefined);}catch{return null;}};
  void(async()=>{
   if(revisit){await clearIntradayCache();if(controller.signal.aborted)return;}
   report('讀取 R2 分K索引');
   let meta:any;
   try{meta=await withRequestTimeout(4000,signal=>fetch('/api/today-dashboard?screen=minutes&refresh=1',{cache:'no-store',signal}).then(readApiJson),controller.signal);if(!meta)throw Error('R2_MINUTES_INDEX_UNAVAILABLE');}catch(e){if(!controller.signal.aborted&&!isRequestAbort(e)){setBurgerProgress('🍔 R2 分K索引暫時無法讀取，保留已有結果');setErrors(old=>[...new Set([...old,(e as Error).message])]);}return;}
   if(controller.signal.aborted)return;
   if(meta.r2Available){
    const version=meta.minutesVersion||`${meta.generationId}:${meta.generatedAt}`;setIntradayCacheVersion(version);
    const saved=revisit||meta.embeddedSummary?null:await minuteScreenCache<{records:ScreenMetric[];cursor:number|null;loadedShards:number;processedShards?:number;errors:any[]}>(version);
    const records=meta.embeddedSummary?meta.records:saved?.records;
    const found=new Map<string,ScreenMetric>((Array.isArray(records)?records:[]).filter(row=>row?.symbol).map((row:ScreenMetric)=>[row.market+':'+row.symbol,row]));let cursor:number|null=meta.embeddedSummary?null:saved?saved.cursor:meta.nextCursor,loadedShards=saved?.loadedShards||0,processedShards=saved?.processedShards??(saved?(saved.cursor??meta.totalShards):0);const warnings:any[]=Array.isArray(saved?.errors)?[...saved.errors.filter(Boolean)]:[];
    const render=()=>{if(controller.signal.aborted)return;setBase(old=>{const next={...old};for(const [key,value]of Object.entries(next))if(value?.burgerVersion!==version)next[key]={...value,burger:undefined,burgerState:undefined,burgerDate:undefined,burgerValues:undefined};for(const [key,row]of found)next[key]={...mergeScreenMetric(next[key],row),burgerVersion:version,burgerScanDate};return next;});setBurgerProgress(processedShards?'已讀 '+processedShards+' / '+meta.totalShards+' 分片':'讀取分 K 摘要');};
    render();
    if(meta.embeddedSummary){void minuteScreenCache(version,{records:[...found.values()],cursor:null,loadedShards:0,processedShards:0,errors:[]});return;}
    if(strategyMode)return;
    const start=cursor??meta.totalShards,offsets=Array.from({length:Math.max(0,meta.totalShards-start)},(_,i)=>start+i),finished=new Set<number>();let next=0,versionChanged=false;
    // Every shard has its own bounded request. No serial pages, sleeps, retries or awaited disk writes.
    await Promise.allSettled(Array.from({length:Math.min(12,offsets.length)},async()=>{while(next<offsets.length&&!controller.signal.aborted&&!versionChanged){const offset=offsets[next++];try{
     const query=new URLSearchParams({screen:'minutes',cursor:String(offset),generation:meta.generationId,...(revisit?{refresh:'1'}:{})}),page=await withRequestTimeout(4000,signal=>fetch('/api/today-dashboard?'+query,{cache:'no-store',signal}).then(readApiJson),controller.signal);if(page.minutesVersion!==version)throw Error('DASHBOARD_GENERATION_CHANGED');if(controller.signal.aborted)return;for(const row of page.records||[])found.set(row.market+':'+row.symbol,row);warnings.push(...page.errors||[]);loadedShards+=page.loadedShards||0;
    }catch(e){if(controller.signal.aborted)return;const errorCode=(e as Error).message||'R2_MINUTES_PAGE_UNAVAILABLE';warnings.push({path:`分片 ${offset+1}`,errorCode});if(errorCode==='DASHBOARD_GENERATION_CHANGED')versionChanged=true;
    }finally{if(!controller.signal.aborted){finished.add(offset);processedShards++;while(cursor!==null&&finished.has(cursor))cursor++;if(cursor!==null&&cursor>=meta.totalShards)cursor=null;
     if(processedShards%12===0)setBurgerProgress('已讀 '+processedShards+' / '+meta.totalShards+' 分片');
    }}}}));
    if(controller.signal.aborted||versionChanged)return;
    render();
    void minuteScreenCache(version,{records:[...found.values()],cursor,loadedShards,processedShards,errors:warnings});
    if(warnings.length&&!controller.signal.aborted)setErrors(old=>[...new Set([...old,...warnings.map(e=>`${e.path||'R2 minutes'}：${e.errorCode}`)])]);
    // A readable partial R2 publication is authoritative; never restart all stocks through Yahoo.
    return;
   }
   if(strategyMode)return;
   if(meta.readFailed){setBurgerProgress('🍔 R2 分K讀取失敗，保留已有結果；未啟動全市場Yahoo掃描');return;}
   report('R2尚無分K發布，使用既有快取與限速備援');
   const missing:string[]=[];
   // Inspect every stock's existing individual-chart cache before making any network request.
   for(let i=0;i<ids.length&&!controller.signal.aborted;i+=8){await Promise.allSettled(ids.slice(i,i+8).filter(key=>!state.has(key)).map(async key=>{const symbol=key.split(':')[1],[fine,hour]=await Promise.all([cachedIntraday(symbol,15),cachedIntraday(symbol,60)]),value=evaluate(fine,hour);if(value?.complete)write(key,value);else missing.push(key);}));report('優先讀取既有快取');}
   // Same requestIntraday entry as the individual chart: R2, retained candles, provider fallback.
   // One stock at a time, at least7 seconds between starts; at most2 interval requests per stock.
   // This remains below the existing20/min provider budget even if the two intervals need separate calls.
   for(const key of missing){if(controller.signal.aborted)return;let attempts=0;for(;;){
    const started=Date.now(),symbol=key.split(':')[1];let failure='',limited=false,r2Only=false;
    try{const fine=await requestIntraday(symbol,15,false,undefined,controller.signal);if(controller.signal.aborted)return;let hour=await cachedIntraday(symbol,60),value=evaluate(fine,hour);if(!value?.complete){hour=await requestIntraday(symbol,60,false,undefined,controller.signal);value=evaluate(fine,hour);}if(controller.signal.aborted)return;
     r2Only=fine.sourceStatus==='nas-r2'&&!fine.refreshFailed&&(!hour||hour.sourceStatus==='nas-r2'||hour.cacheOrigin==='indexeddb');const code=String(fine.errorCode||hour?.errorCode||'');limited=/429|RATE_BUDGET|COOLDOWN|BUSY|CONCURRENCY|DEFERRED/.test(code);if(value?.complete)write(key,value);else failure=code||'MINUTE_HISTORY_INCOMPLETE';
    }catch(error){failure=(error as Error).message||'MINUTE_READ_UNAVAILABLE';limited=/429|RATE_BUDGET|COOLDOWN|BUSY|CONCURRENCY|DEFERRED/.test(failure);}
    if(controller.signal.aborted)return;
    if(limited&&attempts++<1){report('來源限流，保留結果，60秒後續掃');await pause(60000);if(state.has(key))break;continue;}
    if(failure)write(key,null,failure);
    report('分批掃描中');
    if(limited)await pause(60000);else await pause(Math.max(0,(r2Only?500:7000)-(Date.now()-started)));
    break;
   }}
   report('掃描完成');if(reasons.size&&!controller.signal.aborted)setErrors(old=>[...new Set([...old,...[...reasons].map(([key,reason])=>`🍔 ${key}：${reason}（資料暫缺，未判定不符合）`)])].slice(-100));
  })().catch(()=>{}).finally(()=>{if(!controller.signal.aborted)setBurgerDone(burgerKey);});return()=>controller.abort();
 },[ready,run,burgerKey,selected.includes('burger'),burgerCandidates,burgerScanDate,retry,detailPriority,strategyMode]);
 const total=marketCount(snapshot?.masterCount,facts.length);
 const covered=facts.length-unknown.length;
 const unavailable=Math.max(unknown.length,total-covered);
 const loading=data.loading||!ready||(!generation&&!data.error)||!!generation&&(
  dailyStatus==='loading'||dailyChecked!==requestKey||!strategyMode&&overviewDone!==requestKey||historyPending||queuePending||crossPending||
  run&&!financialReady||backupPending||revenuePending||
  selected.includes('burger')&&!!burgerCandidates&&burgerDone!==burgerKey||
  relativeSelected&&!!benchmarkDate&&!validBenchmark(publishedIndex,benchmarkDate)&&indexDone!==indexKey);
 const filterKey=JSON.stringify([selected,query,tdcc?.date,tdcc?.previousDate]);
 const lastResults=useRef<{key:string;rows:typeof matches}|null>(null);
 useEffect(()=>{
  if(!loading||(matches.length>=10&&(!lastResults.current?.rows.length||lastResults.current.key!==filterKey)))lastResults.current={key:filterKey,rows:matches};
 },[loading,filterKey,matches]);
 const previousRows=lastResults.current?.key===filterKey?lastResults.current.rows:null;
 const baseRows=conflicts.length||crossFailed||crossPending?[]:loading&&previousRows?.length?previousRows:matches;
 const quotePasses=(row:ResultStock)=>passesResultQuoteFilters(resultQuotes.get(resultStockKey(row)),resultFilters);
 const industryFor=(row:ResultStock)=>screenResultIndustry(row,industries);
 const quickRows=strategyMode?[]:baseRows.filter(quotePasses);
 const {groups,industry,rows:displayRows}=useScreenIndustry(quickRows,resultFilters,industryFor,dispatchResultFilter,loading||strategyMode);
 const rescue=loading||crossFailed||strategyMode||tdccSelected&&!tdcc?null:suggestRelaxation(
  facts.filter(row=>quotePasses(row)&&(!industry||industryFor(row)===industry)),selected.map(key=>({
   name:smartConditions.find(([id])=>id===key)![1],test:(row:ResultStock)=>row.truth[key],
   remove:()=>{setSelected(selected.filter(id=>id!==key));setEdited(true);setLimit(50);}
  })),displayRows.length);
 const reset=()=>{setEdited(true);setSelected([]);dispatchResultFilter({type:'reset'});setLimit(50);writeMarketSession('smart-results',[]);};
 const list=(rows:readonly ResultStock[])=>rows.slice(0,limit).map(stock=>
  <SmartResultRow key={stock.market+stock.symbol} stock={stock} conditions={selected} onOpen={()=>{
   writeMarketSession('smart-results',displayRows);
   selectStockPool(displayRows.map(r=>r.symbol),'智能選股');
   onPick(stock.symbol);
  }}/>
 );
 if(strategyMode)return <StrategySelection loading={loading} facts={facts} snapshot={snapshot} resultQuotes={resultQuotes} industries={industries} watch={watch} onToggleWatch={onToggleWatch} onPick={onPick} benchmarkStatus={benchmarkStatus}/>;
 const common=new Set<Condition>(['foreignBuy','trustBuy','together','ma5','ma20','volume','yoy','pe']);
 const advancedCount=smartConditions.filter(([id,,group])=>group!=='獨家戰法'&&!common.has(id)&&selected.includes(id)).length;
 const fieldset=(group:string)=><fieldset key={group} className={group==='獨家戰法'?'signature-strategies':undefined}><legend>{group==='獨家戰法'||group==='常用條件'?group:group+'面'}</legend>{smartConditions.filter(([id,,category])=>common.has(id)?group==='常用條件':category===group).map(([id,label])=><label key={id}><input type="checkbox" checked={selected.includes(id)} onChange={e=>{if(id==='burger'){setBurgerDone('');setBurgerProgress('');}setEdited(true);setSelected(e.target.checked?[...selected,id]:selected.filter(c=>c!==id));setLimit(50);}}/><span>{label}</span>{group==='獨家戰法'&&<small>{id==='burger'?'15 分 K × 60 分 K 雙週期均線共振 · 收盤≥MA5／MA10 · 3棒斜率≥−0.5%':id==='threeRatesUp'?threeRatesStrategyDescription:id==='cashFountain'?cashFountainDescription:'個股均線位階高於大盤、逆勢站上均線'}</small>}</label>)}</fieldset>;
 const preset=focusPresets.find(item=>item.conditions.length===selected.length&&item.conditions.every(id=>selected.includes(id)));
 function applyPreset(conditions:Condition[]){
  if(conditions.includes('burger')&&!selected.includes('burger')){
   setBurgerDone('');setBurgerProgress('');
  }
  setEdited(true);
  setSelected([...conditions]);
  setLimit(50);
  setOpened(false);
 }
 return <><section className="focus-presets" aria-label="一鍵焦點策略">
  <h2>一鍵焦點策略</h2>
  <div>{focusPresets.map(item=><button type="button" key={item.name} aria-pressed={preset===item}
    onClick={()=>applyPreset(item.conditions)}>{item.name}</button>)}</div>
  <p role="status">{preset?.note??'點選策略可取代目前條件，展開智能選股可再調整。'}</p>
 </section><details className="smart-screen" open={opened} onToggle={e=>setOpened(e.currentTarget.open)}><summary>智能選股 <span>籌碼 × 基本 × 技術{selected.length?` · ${selected.length} 條件`:''}</span></summary><p>全市場條件取交集；優先使用 R2 日線預計算指標，未滿期明確標示，僅缺少 R2 指標與足夠歷史時使用舊備援。</p><div className="smart-filter-groups">{fieldset('獨家戰法')}{fieldset('常用條件')}
 <details className="smart-advanced">
  <summary>進階條件篩選（可展開）<span>已選 {advancedCount} 項</span></summary>
  <div className="smart-filter-groups">{['籌碼','技術','基本'].map(fieldset)}</div>
 </details></div><div className="smart-filter-actions"><button onClick={reset}>清除條件</button><button onClick={()=>setRetry(n=>n+1)}>更新批次資料</button></div>{relativeSelected&&<p className="market-benchmark-status" role="status">{benchmarkStatus}</p>}<p role="status">{!total||!facts.length?'全市場資料讀取中…':<>全市場普通股（主清單）{facts.length} / {total} 檔
 {progress&&historyPending&&<> · {progress}</>}
 {daily?.r2Available&&<> · 日線 {facts.filter(r=>daily.records[r.market+':'+r.symbol]).length} / {total}（{daily.asOf}）</>}
 {financialLoading?' · 財報讀取中…':financialReady&&financialFilters?' · 財報 '+facts.filter(r=>r.metrics?.financial).length+' / '+total:''}
 {selected.includes('burger')&&<> · {burgerDone!==burgerKey?'雙層漢堡掃描中… '+burgerProgress:'分 K '+facts.filter(r=>r.truth.burger!==undefined).length+' / '+total}</>}</>}</p></details>
 <section className="smart-screen smart-result-card" aria-label="智能選股結果">
 <ScreenQuoteFilters filters={resultFilters} dispatch={action=>{dispatchResultFilter(action);setLimit(50);}}/>
 {(selected.length>0||quickFilterCount>0)&&<>
 <div className="smart-filter-actions"><strong>目前套用條件（共 {selected.length+quickFilterCount} 項）</strong><button onClick={reset}>一鍵清除條件</button></div>
 {!edited&&selected.length>0&&<p>已還原上次篩選條件</p>}
 <div className="smart-match-tags" data-focus={preset?true:undefined}>{selected.map(c=><i key={c}>{smartConditions.find(([id])=>id===c)?.[1]}</i>)}</div>
 {conflicts.length?<p role="alert" className="matrix-buy">條件互斥，請取消其中一項：{conflicts.join('、')}</p>:<>
 <h2 role="status">{tdccSelected&&!tdcc&&!waitingForTdccOnly?'其他條件結果':'智能選股結果'}
 {!waitingForTdccOnly&&<> · {loading?resultStatus(true,total,unavailable,matches.length):crossFailed?'均線判定暫未取得':resultStatus(false,total,unavailable,displayRows.length)}</>}</h2>
 {tdccSelected&&<p role="status">{tdccWaiting?'集保資料讀取中…':tdcc?
  `集保週比較 ${tdcc.previousDate} → ${tdcc.date} · 有效 ${facts.filter(stock=>stock.truth.tdccDistribution!==undefined).length} / ${total} 檔`:
  TDCC_SCREEN_PENDING}{!tdcc&&!waitingForTdccOnly&&' · 以下僅顯示其他條件'}</p>}
 {!loading&&!crossFailed&&!waitingForTdccOnly&&<p>有效覆蓋 {covered} / {total} 檔（全市場普通股主清單）
 {unavailable>0&&<> · 有 {unavailable} 檔因缺資料無法判定</>}</p>}
 {queuePending&&<p>{canonicalProgress||'正在補讀日線'}</p>}
 {crossPending&&<p role="status">正在載入全市場均線判定…</p>}
 {crossFailed&&<p>全市場均線結果尚未取得，可點選「更新批次資料」重試。</p>}</>}
{rescue&&<div className="smart-filter-actions"><span>「{rescue.name}」{rescue.added?'單獨淘汰最多（'+rescue.added+' 檔）':'排除最多（'+rescue.excluded+' 檔），仍受其他條件限制'}，放寬後可確認 {rescue.total} 檔。</span><button onClick={rescue.remove}>放寬此條件</button></div>}
 {(!loading||baseRows.length>0)&&!conflicts.length&&!crossFailed&&!waitingForTdccOnly&&
  <ScreenIndustryStrip groups={groups} total={quickRows.length} industry={industry}
   dispatch={action=>{dispatchResultFilter(action);setLimit(50);}}/>}
 <div className="smart-results">{list(displayRows)}</div>{displayRows.length>limit&&<button className="smart-more" onClick={()=>setLimit(n=>n+50)}>顯示更多（{Math.min(limit,displayRows.length)}/{displayRows.length}）</button>}{selected.some(id=>id==='maCross20'||id==='maCross60')&&<p>剛站上均線需同日報價及至少 {selected.includes('maCross60')?'61':'21'} 根有效日 K，昨日未全數站上才算符合。</p>}<small>量增：今日量超過前5或20日均量1.5倍；爆量長紅另需收高於開3%。均線需各自滿5／10／20日，均量需滿5／20個先前交易日。均線糾結：最高／最低均線差小於3%。營收連增需3個相鄰月份；12月新高需12個實際月份。官方「月均價」不作20MA替代。</small></>}</section>
 {errors.length>0&&diagnosticsTarget&&createPortal(<details className="smart-api-records"><summary>API 請求狀態紀錄</summary>{errors.map((e,i)=><p key={i}>{e}</p>)}</details>,diagnosticsTarget)}</>;
}
