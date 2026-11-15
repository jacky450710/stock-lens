import {readSnapshot,writeSnapshot} from './server-snapshot';
import {officialDay,completeOfficialPrices} from './official-daily';
import {latestCompletedDate} from './data-integrity';
import {marketSourceProxy} from './market-source-proxy';
import {validateLiveQuote,taipeiDate,quotePollDelay} from './live-market';
import {CLASSIFICATION_VERSION} from './market-themes';
import {MARKET_RECORD_VERSION} from './canonical-market';
import catalog from './data/stocks.json';
const inflight=new Map<string,Promise<any>>();
const number=(v:unknown)=>{if(v==null||String(v).trim()===''||String(v)==='-')return null;const n=Number(String(v).replaceAll(',',''));return Number.isFinite(n)?n:null;};
const positive=(v:unknown)=>{const n=number(v);return n!==null&&n>0?n:null;};
async function json(url:string){const response=await fetch(url,{headers:{Accept:'application/json','User-Agent':'Mozilla/5.0 StockLens/2.0',Referer:'https://mis.twse.com.tw/stock/index.jsp'},signal:AbortSignal.timeout(5000)});if(!response.ok)throw Error('QUOTE_HTTP_'+response.status);return response.json() as any;}
export async function savedQuote(id:string){return (await readSnapshot<any>('live-quote:'+id))?.data||null;}
async function baseline(id:string,market:string){
 const completed=latestCompletedDate(),stock=await readSnapshot<any>('stock:'+id),last=stock?.data?.bars?.at(-1),marketSnapshot=await readSnapshot<any>(`market-heatmap:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2`),record=marketSnapshot?.data?.stocks?.find((r:any)=>r.symbol===id&&r.status==='valid');
 const cached=[last,record?{...record,date:record.tradeDate}:null].filter(r=>r&&r.date<=completed).sort((a,b)=>b.date.localeCompare(a.date))[0];if(cached?.date===completed)return cached;
 try{const [r]=await completeOfficialPrices((await officialDay(market,completed)).filter(r=>r.symbol===id),market);if(r&&(!cached||r.date>=cached.date))return r}catch{}return cached||null;
}

function reference(bar:any,date:string){if(!bar)return {previous:null,previousTradeDate:null};return bar.date<date&&bar.date===latestCompletedDate(new Date(`${date}T09:00:00+08:00`))?{previous:bar.close,previousTradeDate:bar.date}:bar.date===date?{previous:bar.previousClose??null,previousTradeDate:bar.previousTradeDate||null}:{previous:null,previousTradeDate:null};}
export function misQuote(payload:any,id:string,market:string,bar:any){
 const r=payload.msgArray?.find((r:any)=>r.c===id&&r.ex===(market==='上櫃'?'otc':'tse'));if(!r||!/^\d{8}$/.test(r.d)||!/^\d{2}:\d{2}:\d{2}$/.test(r.t))throw Error('MIS_QUOTE_MISSING');
 const tradeDate=`${r.d.slice(0,4)}-${r.d.slice(4,6)}-${r.d.slice(6,8)}`,price=positive(r.z)??positive(r.pz);if(price===null)throw Error('MIS_NO_EXECUTED_PRICE');
 const volume=number(r.v),ref=reference(bar,tradeDate),reportedPrevious=positive(r.y);if(reportedPrevious!==null&&ref.previous!==null&&Math.abs(reportedPrevious-ref.previous)>1e-6){ref.previous=null;ref.previousTradeDate=null;}return {id,market,price,open:positive(r.o),high:positive(r.h),low:positive(r.l),volume:volume===null?null:volume*1000,tradeDate,time:`${tradeDate}T${r.t}+08:00`,...ref,source:market==='上櫃'?'TPEx MIS':'TWSE MIS',canonical:false,delayed:false};
}
function officialQuote(id:string,market:string,bar:any){if(!bar)return null;return {id,market,price:bar.close,open:bar.open,high:bar.high,low:bar.low,volume:bar.volume,tradeDate:bar.date,time:`${bar.date}T13:30:00+08:00`,previous:bar.previousClose??null,previousTradeDate:bar.previousTradeDate||null,source:bar.source|| (market==='上櫃'?'TPEx':'TWSE'),canonical:true,delayed:true};}
export async function refreshQuote(id:string){
 if(inflight.has(id))return inflight.get(id)!;
 const task=(async()=>{
  const market=catalog.stocks.find(r=>r.id===id)?.market==='上櫃'?'上櫃':'上市',old=await savedQuote(id),bar=await baseline(id,market);let candidate:any=null;
  const channel=`${market==='上櫃'?'otc':'tse'}_${id}.tw`;
  if(quotePollDelay()===10000||!bar||bar.date<taipeiDate()){
   try{candidate=validateLiveQuote(misQuote(await json(`https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${channel}&json=1&delay=0&_=${Date.now()}`),id,market,bar),old)}catch{}
   if(!candidate)try{candidate=validateLiveQuote(misQuote(await marketSourceProxy({kind:'quote',id},5000),id,market,bar),old)}catch{}
   if(!candidate)try{
    const suffix=market==='上櫃'?'TWO':'TW',result=(await json(`https://query1.finance.yahoo.com/v8/finance/chart/${id}.${suffix}?interval=1m&range=1d`))?.chart?.result?.[0],m=result?.meta;
    if(m?.symbol!==`${id}.${suffix}`)throw Error('YAHOO_SYMBOL_MISMATCH');const time=new Date(m.regularMarketTime*1000).toISOString(),date=taipeiDate(new Date(time)),series=result.indicators?.quote?.[0],i=result.timestamp?.findIndex((t:number,n:number)=>taipeiDate(new Date(t*1000))===date&&positive(series?.open?.[n])!==null);
    candidate=validateLiveQuote({id,market,price:m.regularMarketPrice,open:series?.open?.[i],high:m.regularMarketDayHigh,low:m.regularMarketDayLow,volume:m.regularMarketVolume,time,tradeDate:date,...reference(bar,date),source:'Yahoo Finance 延遲備援',delayed:true,canonical:false},old);
   }catch{}
  }
  // Daily official prices remain in their own dataset. A newer intraday quote never replaces daily OHLC.
  const official=officialQuote(id,market,bar);if(!candidate&&official&&(!old||Date.parse(official.time)>=Date.parse(old.time)))try{candidate=validateLiveQuote(official,old)}catch{}
  if(candidate){candidate.checkedAt=new Date().toISOString();await writeSnapshot('live-quote:'+id,candidate,candidate.tradeDate);return {...candidate,failed:false,checkedAt:new Date().toISOString()};}
  if(old)return {...old,failed:true,checkedAt:new Date().toISOString()};throw Error('QUOTE_SOURCES_UNAVAILABLE');
 })().finally(()=>inflight.delete(id));inflight.set(id,task);return task;
}
