import {boundedText} from './json-response';
import {readNasPremarket} from './nas-market-snapshot';
import {businessDay,shiftDate,latestNightSession,activeTaifexMonth,alignPremarketUS,buildPremarketReport,PREMARKET_MARKETS,PREMARKET_MACRO,finite} from './premarket-report';
import {parseOfficialForeign} from './today-market-summary';
import {parseOfficialHolidays} from './official-institutional-page';
import {VERIFIED_2026_CLOSURES} from './institutional-calendar-evidence';
import {latestCompletedDate,validDate} from './data-integrity';
const agent='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';
const num=(v:any)=>v===null||v===undefined||String(v).trim()===''?null:Number.isFinite(Number(String(v).replace(/[,％%]/g,'').replace('−','-')))?Number(String(v).replace(/[,％%]/g,'').replace('−','-')):null;
let pending:Promise<any>|undefined,cached:{at:number;value:any}|undefined;
async function json(signal:AbortSignal,url:string,body?:any){const response=await fetch(url,{method:body?'POST':'GET',headers:{Accept:'application/json','User-Agent':agent,...(body?{'Content-Type':'application/json',Origin:'https://mis.taifex.com.tw',Referer:'https://mis.taifex.com.tw/futures/'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store',redirect:'manual',signal:AbortSignal.any([signal,AbortSignal.timeout(2500)])});if(!response.ok){await response.body?.cancel().catch(()=>{});throw Error('PREMARKET_HTTP_'+response.status);}return JSON.parse(await boundedText(response,2_000_000));}
function date(value:any){const s=String(value||'').replace(/\D/g,'');if(s.length===8)return s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6);if(s.length===7)return `${Number(s.slice(0,3))+1911}-${s.slice(3,5)}-${s.slice(5)}`;return null;}
const nyDay = (ts: number) => new Date(ts * 1000).toLocaleDateString('sv-SE', {timeZone:'America/New_York'});
const nyTime = (ts: number) => new Date(ts * 1000).toLocaleTimeString('en-GB', {timeZone:'America/New_York', hour12:false});
const taipeiDay = (now: Date) => now.toLocaleDateString('sv-SE', {timeZone:'Asia/Taipei'});

function readYahooQuote(doc: any, symbol: string, name: string, host: string, now: Date) {
 const row = doc.chart?.result?.[0], meta = row?.meta, values = row?.indicators?.quote?.[0]?.close;
 if (meta?.symbol !== symbol || !Array.isArray(values) || !Array.isArray(row.timestamp)) throw Error('PREMARKET_IDENTITY_INVALID');
 const macro = symbol === 'TWD=X' || symbol === '^TNX', nowSeconds = now.getTime()/1000, today = nyDay(nowSeconds);
 const day = macro ? (ts: number) => new Date(ts*1000).toLocaleDateString('sv-SE',{timeZone:meta.exchangeTimezoneName||'UTC'}) : nyDay;
 const regular = meta.currentTradingPeriod?.regular;
 const hasRegular=finite(regular?.start)&&finite(regular?.end)&&regular.end>regular.start;
 const closeReached=(date:string,ts:number)=>hasRegular&&nyDay(regular.start)===date?ts>=regular.end:nyTime(ts)>='16:00:00';
 const hasSession=hasRegular&&nyDay(regular.start)===today;
 const sessionEnded=closeReached(today,nowSeconds);
 const byDate = new Map<string,{time:number;close:number}>();
 row.timestamp.forEach((ts: unknown, i: number) => {
  if (!finite(ts) || ts>nowSeconds || !finite(values[i]) || values[i]<=0) return;
  // Some daily candles carry a UTC date label at midnight instead of an exchange-open timestamp.
  const date = !macro&&ts%86400===0 ? new Date(ts*1000).toISOString().slice(0,10) : day(ts);
  if (!macro&&date>today) return;
  const old = byDate.get(date);
  if (!old || ts>old.time) byDate.set(date,{time:ts,close:values[i]});
 });
 const entries = [...byDate].sort(([a],[b])=>a.localeCompare(b));
 const closed = entries.filter(([d])=>macro || d<today || d===today&&sessionEnded);
 const marketTime = meta.regularMarketTime;
 const live = finite(marketTime) && marketTime<=nowSeconds && finite(meta.regularMarketPrice) && meta.regularMarketPrice>0 &&
  (macro || nyDay(marketTime)===today && !sessionEnded && (hasSession ? marketTime>=regular.start && marketTime<regular.end : nyTime(marketTime)>='09:30:00'));
 const last = closed.at(-1);
 const marketDate=finite(marketTime)&&marketTime<=nowSeconds?nyDay(marketTime):null;
 // The provider sometimes omits or nulls the last daily candle overnight.
 const closingQuote=!macro&&marketDate&&(!last||marketDate>last[0])&&
  closeReached(marketDate,marketTime)&&finite(meta.regularMarketPrice)&&meta.regularMarketPrice>0;
 const useMarketPrice=live||closingQuote;
 if (!useMarketPrice && !last) throw Error('PREMARKET_PRICE_UNAVAILABLE');
 const tradeDate = useMarketPrice ? day(marketTime) : last![0];
 const close = useMarketPrice ? meta.regularMarketPrice : last![1].close;
 const previous = closed.filter(([d])=>d<tradeDate).at(-1)?.[1].close;
 if (!macro && previous===undefined) throw Error('PREMARKET_PREVIOUS_CLOSE_MISSING');
 const closeTime = !macro && hasSession && tradeDate===today ? regular.end : null;
 const timestamp = useMarketPrice ? marketTime : closeTime;
 const change = previous===undefined ? null : close-previous;
 return {symbol,name,date:tradeDate,quoteTime:timestamp===null?null:new Date(timestamp*1000).toISOString(),close,previousClose:previous??null,change,
  changePercent:change!==null && previous!==undefined?change/previous*100:null,mode:live?'latest':'closed',
  source:'Yahoo '+host+'／'+(live?'最新可得報價':closingQuote?'例行盤收盤報價':'日線收盤'),delayMinutes:meta.exchangeDataDelayedBy??null,fetchedAt:now.toISOString()};
}

const nightSession=(s:string)=>/^(盤後(?:交易(?:時段)?)?|夜盤|after[ -]?hours)$/i.test(s);
const daySession=(s:string)=>/^(一般(?:交易(?:時段)?)?|日盤|regular(?: trading session)?)$/i.test(s);

async function officialFutures(now:Date,calendar:Promise<readonly string[]>,signal:AbortSignal) {
 const [rows,closures]=await Promise.all([json(signal,'https://openapi.taifex.com.tw/v1/DailyMarketReportFut'),calendar]);
 return parseTaifexPublication(rows,now,closures);
}

export function parseTaifexPublication(rows:unknown,now:Date,closures:readonly string[]){
 if (!Array.isArray(rows)) throw Error('TAIFEX_SCHEMA_INVALID');
 const parsed=rows.flatMap((r:any)=>{
  const month=String(r['ContractMonth(Week)']||r.ContractMonth||r['到期月份(週別)']||'').trim();
  const close=num(r.Last??r['最後成交價']), d=date(r.Date??r['交易日期']??r['日期']), session=String(r.TradingSession??r['交易時段']??'').trim();
  if (String(r.Contract??r['契約']).trim()!=='TX' || !d || !activeTaifexMonth(month,d) || !finite(close) || close<=0) return [];
  const change=num(r.Change??r['漲跌價']), reference=change!==null && close-change>0 ? close-change : null;
  const changePercent=num(r['Change%']??r['漲跌%']??r['漲跌幅%']) ?? (reference && change!==null ? change/reference*100 : null);
  return [{symbol:'TX',contractMonth:month,date:d,close,change,changePercent,
   open:num(r.Open??r['開盤價']),settlement:num(r.SettlementPrice??r.Settlement??r['結算價']),
   high:num(r.High??r['最高價']),low:num(r.Low??r['最低價']),reference,session,quoteMode:'closed',source:'TAIFEX 官方每日盤後行情'}];
 });
 const night=parsed.filter(row=>nightSession(row.session)&&row.date<=latestNightSession(now,closures)&&activeTaifexMonth(row.contractMonth,row.date,now)).sort((a,b)=>b.date.localeCompare(a.date)||a.contractMonth.localeCompare(b.contractMonth))[0];
 return {night,days:parsed.filter(row=>daySession(row.session))};
}

export function withDayComparison(night:any, days:any[],closures:readonly string[],prior?:any) {
 if (!night) return null;
 if (!validDate(night.date)) return night;
 // A Friday night quote carries Monday's trade date. Never use Monday's day session.
 const date=businessDay(night.date,-1,closures);
 const day=days.find(row=>row.contractMonth===night.contractMonth&&row.date===date);
 const saved=[night,prior].find(row=>row?.contractMonth===night.contractMonth&&row.dayDate===date);
 return {...night,dayDate:day||saved?date:null,
  dayClose:day?.close??saved?.dayClose??null,dayHigh:day?.high??saved?.dayHigh??null,
  dayLow:day?.low??saved?.dayLow??null,daySettlement:day?.settlement??saved?.daySettlement??null};
}
export function parseTaifexNightQuote(doc:any,now:Date,closures?:readonly string[]){
 const envelope=doc?.RtData,rows=envelope?.QuoteList;
 if(!Array.isArray(rows))throw Error('TAIFEX_LATEST_SCHEMA_UNAVAILABLE');

 const parsed=rows.flatMap((row:any)=>{
  const id=String(row.SymbolID||'').trim(),close=num(row.CLastPrice);
  const digits=String(row.CTime||row.TradeTime||row.CTradeTime||row.CDealTime||'').trim().split('.')[0].replace(/:/g,'');
  if(!finite(close)||close<=0||!/^[0-9]{5,6}$/.test(digits))return [];
  const time=digits.padStart(6,'0').replace(/^(..)(..)(..)$/, '$1:$2:$3');
  if(!/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(time)||time>='06:00:00'&&time<'15:00:00')return [];

  // MarketType 1 keeps CDate on the evening opening date after midnight.
  const evening=time>='15:00:00',openDate=date(row.CDate);
  const legacyDate=date(row.DealDate||row.QuoteDate||row.CTradeDate);
  const reportedSession=date(row.TradingDate||row.TradeDate||envelope.TradingDate||envelope.TradeDate);
  const calendar=legacyDate&&validDate(legacyDate)?legacyDate:null;
  const start=openDate&&validDate(openDate)?openDate:calendar?shiftDate(calendar,evening?0:-1)
   :reportedSession&&validDate(reportedSession)?businessDay(reportedSession,-1,closures):null;
  if(!start)return [];
  const session=businessDay(start,1,closures);
  const quoteDate=shiftDate(start,evening?0:1),quoteAt=quoteDate+'T'+time+'+08:00';
  if(Date.parse(quoteAt)>now.getTime())return [];

  const short=/^TXF([A-L])(\d)(?:-M)?$/.exec(id);
  const year=Number(start.slice(0,4));
  const month=/^TXF\d{6}$/.test(id)?id.slice(3):short
   ?String(year+(Number(short[2])-year%10+10)%10)+String(short[1].charCodeAt(0)-64).padStart(2,'0'):'';
  if(!activeTaifexMonth(month,session,now))return [];

  const reference=num(row.CRefPrice),change=num(row.CDiff)??(reference&&reference>0?close-reference:null);
  const changePercent=num(row.CDiffRate)??(reference&&reference>0&&change!==null?change/reference*100:null);
  const closed=String(row.Status||'').trim()==='TC'||Date.parse(shiftDate(start,1)+'T05:00:00+08:00')<=now.getTime();
  return [{symbol:'TX',contractMonth:month,date:session,tradeDate:session,quoteDate,quoteTime:time,quoteAt,close,open:num(row.COpenPrice),high:num(row.CHighPrice),low:num(row.CLowPrice),
   reference,change,changePercent,session:'盤後',quoteMode:closed?'closed':'latest',source:closed?'TAIFEX 公開報價／夜盤最後成交':'TAIFEX 公開報價／來源時刻'}];
 });
 return parsed.sort((a,b)=>b.date.localeCompare(a.date)||a.contractMonth.localeCompare(b.contractMonth)
  ||b.quoteAt.localeCompare(a.quoteAt))[0]||null;
}

export function selectTaifexNight(live:any,published:any,prior:any,now:Date,closures?:readonly string[]){
 let night=live&&(!published||live.date>=published.date)?live:published;
 if(prior&&activeTaifexMonth(prior.contractMonth,prior.date,now)&&
  (!night||prior.date>night.date||night===live&&prior.date===night.date&&prior.contractMonth===night.contractMonth&&prior.quoteAt>night.quoteAt)){
  night={...prior,retained:true};
 }
 if(!night)return null;
 // Only the opening price is immutable between snapshots of the same contract/session.
 const sameSession=[published,prior].find(q=>q?.date===night.date&&q.contractMonth===night.contractMonth&&q.open>0);
 return {...night,open:night.open>0?night.open:sameSession?.open??null,awaitingUpdate:night.date<latestNightSession(now,closures)};
}

let holidayCache:{year:number;at:number;closures:string[]}|undefined;
async function taifexClosures(now:Date,retained:unknown,signal:AbortSignal){
 const year=Number(taipeiDay(now).slice(0,4));
 if(holidayCache?.year===year&&Date.now()-holidayCache.at<86400000)return holidayCache.closures;
 const years=new Set([year,Number(shiftDate(taipeiDay(now),-10).slice(0,4)),Number(shiftDate(taipeiDay(now),10).slice(0,4))]);
 const reports=await Promise.allSettled([...years].map(async y=>
  parseOfficialHolidays(await json(signal,'https://www.twse.com.tw/holidaySchedule/holidaySchedule?response=json&queryYear='+y),y)));
 const previous=Array.isArray(retained)?retained.filter(day=>typeof day==='string'&&validDate(day)):[];
 const closures=[...new Set([...VERIFIED_2026_CLOSURES,...reports.flatMap((r,i)=>
  r.status==='fulfilled'?[...r.value]:previous.filter(day=>Number(day.slice(0,4))===[...years][i]))])];
 if(reports.every(r=>r.status==='fulfilled'))holidayCache={year,at:Date.now(),closures};
 return closures;
}

async function latestNight(now:Date,closures:Promise<readonly string[]>,signal:AbortSignal){
 const doc=await json(signal,'https://mis.taifex.com.tw/futures/api/getQuoteList',{MarketType:'1',SymbolType:'F',KindID:'1',CID:'TXF',ExpireMonth:'',RowSize:'全部',PageNo:'',SortColumn:'',AscDesc:'A'});
 return parseTaifexNightQuote(doc,now,await closures);
}
/** User-requested server refresh, coalesced for30 seconds; never writes R2 or member data. */
export function refreshPremarket(){if(cached&&Date.now()-cached.at<30000)return Promise.resolve(cached.value);if(pending)return pending;
 pending=(async()=>{const retained=cached?.value?.report||(await readNasPremarket().catch(()=>null))?.report||{},errors:any[]=[],items=[...PREMARKET_MARKETS,...PREMARKET_MACRO],received=new Map<string,any>();let next=0,throttled=false;const blocked=new Set<string>();
 const signal=AbortSignal.timeout(5000);
 const nightNow=new Date(),closures=taifexClosures(nightNow,retained.nightClosures,signal);
 const futures=Promise.allSettled([latestNight(nightNow,closures,signal),officialFutures(nightNow,closures,signal),(async()=>{const target=latestCompletedDate(),doc=await json(signal,`https://www.twse.com.tw/fund/BFI82U?response=json&dayDate=${target.replaceAll('-','')}&type=day`);return parseOfficialForeign(doc,target);})()]);
 await Promise.allSettled(Array.from({length:4},async()=>{while(next<items.length){const [symbol,name]=items[next++];if(throttled||signal.aborted){errors.push({symbol,errorCode:throttled?'PROVIDER_429_RETAINED':'PREMARKET_REFRESH_TIMEOUT'});continue;}let last:unknown;for(const host of ['query1.finance.yahoo.com','query2.finance.yahoo.com']){if(signal.aborted)break;if(blocked.has(host))continue;try{const doc=await json(signal,`https://${host}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=5d&includePrePost=false`);received.set(symbol,readYahooQuote(doc,symbol,name,host,new Date()));last=null;break;}catch(e){last=e;if(/HTTP_429/.test((e as Error).message)){throttled=true;break;}if(/HTTP_40[13]/.test((e as Error).message))blocked.add(host);}}if(last)errors.push({symbol,errorCode:(last as Error).message});}}));
 const get=(spec:readonly (readonly [string,string])[],old:any[])=>spec.map(([symbol,name])=>received.get(symbol)||(old||[]).find((r:any)=>r.symbol===symbol)?{...(received.get(symbol)||(old||[]).find((r:any)=>r.symbol===symbol)),symbol,name,...(!received.has(symbol)?{retained:true}:{})}:{symbol,name,unavailable:true});
 const priorCloses=(retained.markets||[]).filter((row:any)=>row.mode!=='latest');
 const aligned=alignPremarketUS(get(PREMARKET_MARKETS,priorCloses),priorCloses);
 for(const row of aligned.markets)if(row.unavailable)errors.push({symbol:row.symbol,errorCode:'US_SESSION_CLOSE_PENDING',date:aligned.usTradeDate});
 const [latest,official,spot]=await futures;
 const live=latest.status==='fulfilled'?latest.value:null, publication=official.status==='fulfilled'?official.value:null;
 const nightClosures=await closures;
 const night=withDayComparison(selectTaifexNight(live,publication?.night,retained.night,nightNow,nightClosures),publication?.days||[],nightClosures,retained.night);
 if (!night) errors.push({symbol:'TX',errorCode:'TAIFEX_NIGHT_SESSION_NOT_PUBLISHED'});
 else if(night.awaitingUpdate)errors.push({symbol:'TX',errorCode:'TAIFEX_LATEST_NIGHT_PENDING',date:night.date});
 for(const [label,result]of [['TAIFEX_LATEST',latest],['TAIFEX_DAILY',official],['FOREIGN_SPOT',spot]] as const)if(result.status==='rejected')errors.push({symbol:label,errorCode:(result.reason as Error)?.message||'UNAVAILABLE'});
 const now=new Date(),report=buildPremarketReport({...retained,documentType:'premarket-summary',tradeDate:now.toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}),generatedAt:now.toISOString(),mode:'latest-available',...aligned,macro:get(PREMARKET_MACRO,retained.macro),night,nightClosures,observations:{...retained.observations,foreignSpot:spot.status==='fulfilled'&&spot.value?spot.value:retained.observations?.foreignSpot||null},refreshErrors:errors,updatedQuotes:received.size,notes:[],status:errors.length?'PARTIAL':'UPDATED'}),value={kind:'premarket',r2Available:!!retained.generatedAt,asOf:report.tradeDate,report};cached={at:Date.now(),value};return value;
 })().finally(()=>{pending=undefined;});return pending;
}
