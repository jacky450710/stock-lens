'use client';
import {withRequestTimeout} from '@/lib/request-timeout';
import {useEffect,useMemo,useRef,useState} from 'react';
import {CandleChart} from './candle-chart';
import type {ChartViewport} from '@/lib/chart-viewport';
import {ChipHistoryPanel,IndexIndicators} from './index-history-panels';
import {IndexTrend} from './index-trend';
import {indexNames,indexSymbols,indexScreen,mergeIndexDays,publishedIndexTape,type ChipsReport,type ChipDay,type IndexInterval,type IndexTape} from '@/lib/index-tape';
import {marketBreadth,type MarketName,type TodaySnapshot} from '@/lib/today-dashboard-model';
import {stockPriceLimit} from '@/lib/stock-price-limit';
import type {ForeignReading,IndexReading} from '@/lib/today-market-summary';
import {validDate} from '@/lib/data-integrity';
import {chartView} from '@/lib/chart-view';
import './index-market.css';

const number=(n:number|null|undefined, digits=2)=>n==null||!Number.isFinite(n)?'—':n.toLocaleString('zh-TW',{maximumFractionDigits:digits,minimumFractionDigits:digits});
const signed=(n:number|null|undefined,digits=2)=>n==null?'—':(n>0?'+':'')+number(n,digits);
const tone=(n:number|null|undefined)=>!n?'':n>0?'ix-up':'ix-down';
const pending=new Map<string,Promise<unknown>>();
const cache=new Map<string,{at:number;value:unknown}>();
function useMarketResponse<T>(key:string|null,refresh:number){
 const [entry,setEntry]=useState<{key:string;refresh:number;value:T|undefined}|null>(null);
 useEffect(()=>{
  if(!key)return;
  const saved=cache.get(key);
  if(saved&&Date.now()-saved.at<60000&&!refresh){setEntry({key,refresh,value:saved.value as T});return;}
  let active=true;
  const freshKey=key+':refresh',requestKey=refresh?freshKey:key;
  let task=pending.get(freshKey)??pending.get(requestKey);
  if(!task){
   task=withRequestTimeout(12000,signal=>fetch('/api/today-dashboard?screen='+key+(refresh?'&refresh=1':''),{cache:'no-store',signal})
    .then(async r=>{
     if(!r.ok)throw Error('INDEX_READ_FAILED');
     const value=await r.json();
     if(key==='market-chips'){
      if(!value?.report)throw Error('MARKET_CHIPS_UNAVAILABLE');
      const retained=cache.get(key)?.value as {report:ChipsReport}|undefined;
      if(retained&&retained.report.targetTradeDate>value.report.targetTradeDate)return retained;
     }
     if(refresh||(!pending.has(freshKey)&&cache.get(key)===saved))cache.set(key,{at:Date.now(),value});
     return value;
    })).finally(()=>pending.delete(requestKey));
   pending.set(requestKey,task);
  }
  void task.catch(()=>cache.get(key)?.value).then(value=>{if(active)setEntry({key,refresh,value:value as T|undefined});});
  return ()=>{active=false;};
 },[key,refresh]);
 const current=key&&entry?.key===key?entry:null;
 return {value:key?(current?.value??cache.get(key)?.value as T|undefined):undefined,settled:!!current&&current.refresh===refresh};
}
const useMarketData=<T,>(key:string|null,refresh:number)=>useMarketResponse<T>(key,refresh).value;

export function useHomeIndexData(refresh:number){
 const chips=useMarketResponse<{report:ChipsReport}>('market-chips',refresh);
 const tape=useMarketResponse<IndexTape>(indexScreen('TWSE','tape'),refresh);
 return {chips:chips.value?.report,chipChecked:chips.settled,tape:tape.value,tapeChecked:tape.settled};
}

export function homeOfficialForeign(chips?:ChipsReport,fallback?:ForeignReading|null):ForeignReading|null{
 const amount=chips?.values?.foreign,date=chips?.targetTradeDate;
 if(fallback?.scope==='外資（含外資自營商）'&&fallback.date===date)return fallback;
 if(date&&validDate(date)&&typeof amount==='number'&&Number.isFinite(amount)&&(!fallback||date>=fallback.date)){
  return {amount,date,scope:'上市',source:'NAS R2 / TWSE BFI82U'};
 }
 return fallback??null;
}
function indexQuote(market:MarketName, tape:IndexTape|undefined, official:IndexReading|null,
 snapshot:TodaySnapshot, chips?:ChipsReport, dailyTape?:IndexTape){
 const candidate=chips?.indices?.[market],r2=market==='TWSE'?official:null,otc=market==='TPEx';
 const cash=candidate&&validDate(candidate.date)&&candidate.date<=chips!.targetTradeDate&&
  typeof candidate.close==='number'&&Number.isFinite(candidate.close)&&candidate.close>0?candidate:null;
 const date=[cash?.date,r2?.date,tape?.asOf,dailyTape?.asOf].filter((value):value is string=>!!value).sort().at(-1)??'';
 const matchedTape=tape?.asOf===date?tape:undefined,tapeBars=matchedTape?.bars??[];
 const daily=dailyTape?.asOf===date?dailyTape:undefined;
 const closing=cash?.date===date?cash:null,reading=r2?.date===date?r2:null;
 const last=tapeBars.at(-1),dailyBar=daily?.bars.at(-1),live=dailyBar?.provisional===true;
 const confirmedClose=closing?.close??reading?.close??matchedTape?.closingPrice??(live?null:dailyBar?.close);
 const close=confirmedClose??dailyBar?.close??last?.close??null;
 const bars=last&&last.date.slice(11,16)==='13:30'&&confirmedClose!=null&&last.close!==confirmedClose?
  [...tapeBars.slice(0,-1),{...last,close:confirmedClose,high:Math.max(last.high,confirmedClose),low:Math.min(last.low,confirmedClose)}]:tapeBars;
 const cashReference=closing?.previousClose??(closing?.close&&closing.change!=null?closing.close-closing.change:null);
 const reference=Number.isFinite(cashReference)&&cashReference!>0?cashReference:null;
 const readingReference=reading?.changePoints!=null?reading.close-reading.changePoints:
  reading?reading.close/(1+reading.changePercent/100):null;
 const prev=reference??(Number.isFinite(readingReference)&&readingReference!>0?readingReference:null)??matchedTape?.previous??daily?.previous??null;
 const change=close!==null&&prev!==null?close-prev:null;
 const ordinary=snapshot.quotes.filter(q=>q.market===market&&/^[1-9]\d{3}$/.test(q.symbol));
 const rows=ordinary.filter(q=>q.date===date);
 const breadthDate=otc&&!marketBreadth(rows).known
  ?ordinary.reduce((day,q)=>(!date||q.date<=date)&&q.date>day&&q.pct!==null&&q.close!==null&&q.shares!==0?q.date:day,'')
  :date;
 const countRows=breadthDate===date?rows:ordinary.filter(q=>q.date===breadthDate);
 const breadth=marketBreadth(countRows);
 const amount=closing?.turnover??dailyBar?.turnoverValue;
 const total=amount??(rows.length&&rows.every(q=>q.turnover!==null)?rows.reduce((sum,q)=>sum+q.turnover!,0):null);
 const limits=countRows.flatMap(q=>{
  if(q.shares===0||q.close===null||q.pct===null)return [];
  const previousClose=q.previousClose??(q.change!=null?q.close-q.change:null);
  if(otc&&!(previousClose!=null&&previousClose>0))return [];
  return [stockPriceLimit({...q,previousClose})];
 });
 return {date,bars,close,prev,change,pct:prev&&change!==null?change/prev*100:null,
  source:closing?'NAS R2 / '+market:reading?.source??(matchedTape?.volumeBasis==='official'?'NAS R2 分時指數':last||dailyBar?'分時指數':null),
  open:dailyBar?.open??closing?.open??bars[0]?.open,
  high:bars.length?Math.max(...bars.map(bar=>bar.high)):dailyBar?.high??closing?.high??null,
  low:bars.length?Math.min(...bars.map(bar=>bar.low)):dailyBar?.low??closing?.low??null,
  time:reading||matchedTape?.closingPrice!=null||!live&&closing?.close!=null?'13:30':daily?.time??matchedTape?.time??'',
  volumeBasis:matchedTape?.volumeBasis,volumeMinutes:matchedTape?.volumeMinutes,
  total,prior:closing?.previousTurnover??daily?.bars.at(-2)?.turnoverValue??
   (chips?.targetTradeDate===date?chips.previousTurnover?.[market]:null),
  scope:amount!=null?'指數成交金額':'R2 普通股成交金額',
  up:breadth.known?breadth.up:null,down:breadth.known?breadth.down:null,breadthDate,
  limitUp:limits.length?limits.filter(limit=>limit==='up').length:null,limitDown:limits.length?limits.filter(limit=>limit==='down').length:null};
}
type Quote=ReturnType<typeof indexQuote>;
export function listedIndexQuote(snapshot:TodaySnapshot,official:IndexReading|null,chips?:ChipsReport,tape?:IndexTape){
 const published=publishedIndexTape(chips,'TWSE');
 const effectiveTape=published&&(!tape||published.asOf>=tape.asOf)?published:tape;
 return indexQuote('TWSE',effectiveTape,official,snapshot,chips);
}
function Change({q}:{q:Quote}){
 return <span className={tone(q.change)}>{signed(q.change)} <span>（{q.pct==null?'—':signed(q.pct)+'%'}）</span></span>;
}
function IndexHeader({market,q}:{market:MarketName;q:Quote}){
 return <><header><b>{indexNames[market]}</b><small>{q.date} {q.time}</small></header>
  <div className="ix-quote"><div><strong className={tone(q.change)}>{number(q.close)}</strong><Change q={q}/></div>
  <div className="ix-turnover"><small>總量（億）</small><b>{number(q.total==null?null:q.total/1e8)}</b></div></div></>;
}
type Metric=[string,string,string,number?,boolean?];
const spot:Metric[][]=[
 [['外資（不含外資自營商）','foreign','億',1e8,true],['投信買賣超','trust','億',1e8,true],['自營商買賣超','dealer','億',1e8,true],['三大法人合計','total','億',1e8,true]],
 [['融資變動','financingChange','億',1e8,true],['融券變動','shortChange','張',1,true],['融資維持率','maintenance','%']]];
const positions:Metric[][]=[
 [['外資台指淨未平倉','foreignTx','口',1,true],['外資台指淨未平倉變動','foreignTxChange','口',1,true],['Put/Call Ratio','putCallOpenInterest','%']],
 [['小台散戶淨未平倉','mini','口',1,true],['小台淨未平倉變動','miniChange','口',1,true],['小台多空比','miniRatio','%',1,true]],
 [['微台散戶淨未平倉','micro','口',1,true],['微台淨未平倉變動','microChange','口',1,true],['微台多空比','microRatio','%',1,true]]];
function ChipCard({title,groups,report,futures=false,foreign}:{foreign?:ForeignReading|null;title:string;groups:Metric[][];report?:ChipsReport;futures?:boolean}){
 const date=futures&&report?.futuresTradeDate!==undefined
  ? report.futuresTradeDate??report.putCallTradeDate
  : report?.targetTradeDate;
 return <section className="ix-card ix-chips"><header><h3>{title}</h3><small>{date}</small></header>
 {groups.map(group=><dl key={group[0][1]}>{group.map(([label,key,unit,scale=1,directional])=>{
  const inclusive=key==='foreign'&&foreign?.date===date&&foreign?.scope==='外資（含外資自營商）';
  const n=inclusive?foreign.amount:report?.values[key],v=n==null?null:n/scale,digits=unit==='張'||unit==='口'?0:2;
  const ratioDate=key==='putCallOpenInterest'&&report?.putCallTradeDate;
  return <div key={key}><dt>{inclusive?foreign.scope:label}{ratioDate&&ratioDate!==date&&<small> {ratioDate}</small>}</dt><dd className={directional?tone(v):''}>{v===null?'—':(directional?signed(v,digits):number(v,digits))+' '+unit}</dd></div>;
 })}</dl>)}</section>;
}
const frames=[['15m','15 分'],['60m','60 分'],['day','日 K'],['week','週 K'],['month','月 K']] as const;
type Frame=typeof frames[number][0];
const tabs={trend:'走勢',candles:'K 線',institutions:'法人',margin:'資券'} as const;
function IndexDetail({market,q,onClose,refresh,chips,tpexDaily}:{market:MarketName;q:Quote;onClose:()=>void;refresh:number;chips?:ChipsReport;tpexDaily?:IndexTape}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [tab,setTab]=useState<keyof typeof tabs>('trend'),[frame,setFrame]=useState<Frame>('day'),[hover,setHover]=useState<number|null>(null);
 useEffect(()=>{const el=dialog.current!;el.showModal();return ()=>el.close();},[]);
 const [view,setView]=useState<ChartViewport|null>(null);
 const otc=market==='TPEx',intraday=!otc&&(frame==='15m'||frame==='60m');
 const needDaily=tab==='trend'?q.prior==null:tab!=='candles'||!intraday;
 const listedDaily=useMarketData<IndexTape>(!otc&&needDaily?indexScreen(market,'daily'):null,refresh);
 const daily=otc?tpexDaily:listedDaily;
 const minutes=useMarketData<IndexTape>(tab==='candles'&&intraday?indexScreen(market,frame as IndexInterval):null,refresh);
 const data=tab==='candles'?(intraday?minutes:daily):undefined;
 const days:ChipDay[]=chips?.historyByMarket?.[market]??(market==='TWSE'&&chips?.values?[{date:chips.targetTradeDate,...chips.values}]:[]);
 const session=daily?.bars.findIndex(b=>b.date===q.date)??-1;
 const prior=q.prior??(session>0?daily?.bars[session-1]?.turnoverValue:null);
 const chart=useMemo(()=>{
  if(!data?.bars.length)return null;
  const selected=chartView(data.bars,indexSymbols[market],intraday?'day':frame as 'day'|'week'|'month','raw');
  return {...selected,id:indexSymbols[market]+frame,analysis:{...selected.analysis,...(intraday?{timeframe:frame==='15m'?'minute15':'hour60',modeLabel:frame==='15m'?'15 分 K':'60 分 K'}:{}),formations:null}};
 },[data,market,frame,intraday]);
 const stats=[['開盤',number(q.open)],['最高',number(q.high)],['最低',number(q.low)],
  ['振幅（%）',number(q.prev&&q.high!=null&&q.low!=null?(q.high-q.low)/q.prev*100:null)],
  ['總量（億）',number(q.total==null?null:q.total/1e8)],['昨量（億）',number(prior==null?null:prior/1e8)],
  ['上漲家數',number(q.up,0)],['下跌家數',number(q.down,0)],['漲停家數',number(q.limitUp,0)],['跌停家數',number(q.limitDown,0)]];
 return <dialog ref={dialog} className="ix-detail" aria-label={indexNames[market]+'詳情'} onCancel={e=>{e.preventDefault();onClose();}}>
  <div className="ix-shell"><button type="button" className="ix-back" onClick={onClose}>← 返回今日</button>
  <IndexHeader market={market} q={q}/><nav aria-label="指數圖表">{(Object.keys(tabs) as (keyof typeof tabs)[]).map(t=><button key={t} aria-pressed={t===tab} onClick={()=>setTab(t)}>{tabs[t]}</button>)}</nav>
  {tab==='trend'?<><IndexTrend bars={q.bars} previous={q.prev} volumeBasis={q.volumeBasis} volumeMinutes={q.volumeMinutes} interactive/><dl className="ix-stats">{stats.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl><small>{q.scope} · 家數 {q.breadthDate}（R2 {otc?'上櫃':'上市'}普通股）</small></>:tab==='candles'?<>
   <nav aria-label="K 線週期">{frames.map(([id,label])=><button key={id} aria-pressed={id===frame} disabled={otc&&(id==='15m'||id==='60m')} onClick={()=>setFrame(id)}>{label}</button>)}</nav>
   {otc&&<small>櫃買指數提供日／週／月 K</small>}
   {chart?<><div className="ix-ma">{[5,10,20,60].map(n=><span key={n}>MA{n} {number(chart.analysis['m'+n]?.[hover??chart.bars.length-1])}</span>)}</div><CandleChart key={chart.id} data={chart} count={60} hoverIndex={hover} onHover={setHover} onViewport={setView} indexVolume/><IndexIndicators chart={chart} view={view}/></>:<small>此週期尚未取得 K 線</small>}
  </>:<ChipHistoryPanel days={days} bars={daily?.bars??[]} spot={tab==='institutions'} indexLabel={indexNames[market]}/>}</div></dialog>;
}
function indexInUrl(){
 const value=new URLSearchParams(location.search).get('index');
 return value==='TWSE'||value==='TPEx'?value:null;
}
export function IndexMarket({snapshot,listed,chips,refresh,foreign}:{foreign?:ForeignReading|null;snapshot:TodaySnapshot;listed:Quote;chips?:ChipsReport;refresh:number}){
 const [detail,setDetail]=useState<MarketName|null>(null);
 useEffect(()=>{const sync=()=>setDetail(indexInUrl());sync();window.addEventListener('popstate',sync);return ()=>window.removeEventListener('popstate',sync);},[]);
 function open(market:MarketName){
  const u=new URL(location.href);history.replaceState({...history.state,indexParent:true},'',u);
  u.searchParams.set('tab','dashboard');u.searchParams.set('index',market);history.pushState({indexMarket:market},'',u);setDetail(market);
 }
 function close(){
  if(history.state?.indexMarket){history.back();return;}
  const u=new URL(location.href);u.searchParams.delete('index');history.replaceState({},'',u);setDetail(null);
 }
 const otc=useMarketData<IndexTape>(indexScreen('TPEx','daily'),refresh);
 const storedOtc=chips?.indexDaily?.TPEx;
 const otcDaily=useMemo(()=>{
  const bars=mergeIndexDays(storedOtc??[],otc?.bars??[]),last=bars.at(-1);
  return last?{bars,asOf:last.date,time:last.provisional?otc?.time??'':'13:30',
   previous:last.previousClose??(last.date===otc?.asOf?otc.previous:null)??bars.at(-2)?.close??null}:undefined;
 },[storedOtc,otc]);
 const counter=useMemo(()=>indexQuote('TPEx',publishedIndexTape(chips,'TPEx'),null,snapshot,chips,otcDaily),[otcDaily,snapshot,chips]);
 const total=(listed.up??0)+(listed.down??0);
 return <section className="ix-markets" aria-label="市場指數與籌碼">
  <div className="ix-card"><button className="ix-main" onClick={()=>open('TWSE')} aria-label="加權指數走勢與 K 線"><span className="ix-more">更多 ›</span><IndexHeader market="TWSE" q={listed}/>
   <IndexTrend bars={listed.bars} previous={listed.prev} volumeBasis={listed.volumeBasis} volumeMinutes={listed.volumeMinutes}/><div className="ix-breadth"><span>↗ 上漲 {number(listed.up,0)} 家</span><span>↘ 下跌 {number(listed.down,0)} 家</span></div>
   <div className="ix-track">{total>0&&<i style={{width:100*listed.up!/total+'%'}}/>}</div></button>
   <button className="ix-otc" onClick={()=>open('TPEx')}><b>櫃買指</b><div><strong>{number(counter.close)}</strong><Change q={counter}/></div><IndexTrend bars={counter.bars} previous={counter.prev} volumeBasis={counter.volumeBasis} volumeMinutes={counter.volumeMinutes} mini/><span>›</span></button>
  </div><div className="ix-chip-grid"><ChipCard title="大盤籌碼" groups={spot} report={chips} foreign={foreign}/><ChipCard title="台指期籌碼" groups={positions} report={chips} futures/></div>
  {detail&&<IndexDetail key={detail} market={detail} q={detail==='TWSE'?listed:counter} onClose={close} refresh={refresh} chips={chips} tpexDaily={otcDaily}/>}
 </section>;
}
