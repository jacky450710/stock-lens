import {parseYahooPublishedIntraday,assertIntradayPublication} from './intraday-candles';
import {MarketReaderError} from './market-reader-protocol';
const data=new Map<string,{at:number;task:Promise<any>}>();let active=0,blockedUntil=0;const recent:number[]=[];
/** One shared five-minute request for both 15/60 views, no cookies, secrets, writes or background retries. */
async function readYahooPublishedIntraday(symbol:string,market:string,interval:15|60,trusted?:any,transport:typeof fetch=fetch){
 if(!/^\d{4,6}$/.test(symbol)||!['上市','上櫃'].includes(market))throw new MarketReaderError('YAHOO_INTRADAY_IDENTITY_INVALID',400);
 const key=market+':'+symbol,now=Date.now();let hit=data.get(key);
 if(!hit||now-hit.at>300000){
  if(now<blockedUntil)throw new MarketReaderError('YAHOO_INTRADAY_COOLDOWN');while(recent.length&&recent[0]<now-60000)recent.shift();if(active>=2||recent.length>=10)throw new MarketReaderError('YAHOO_INTRADAY_RATE_BUDGET');active++;recent.push(now);
  const task=(async()=>{let response:Response|undefined;try{response=await transport('https://query1.finance.yahoo.com/v8/finance/chart/'+symbol+(market==='上櫃'?'.TWO':'.TW')+'?range=1mo&interval=5m&includePrePost=false',{redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(6500),headers:{Accept:'application/json'}});if(!response.ok){if([401,403,429].includes(response.status))blockedUntil=Date.now()+(response.status===429?900000:60000);throw new MarketReaderError('YAHOO_INTRADAY_HTTP_'+response.status,503,response.status);}const reader=response.body?.getReader();if(!reader)throw new MarketReaderError('YAHOO_INTRADAY_EMPTY');const chunks:Uint8Array[]=[];let size=0;try{for(;;){const row=await reader.read();if(row.done)break;size+=row.value.length;if(size>2000000)throw new MarketReaderError('YAHOO_INTRADAY_SIZE_LIMIT');chunks.push(row.value);}}finally{await reader.cancel().catch(()=>{});}const b=new Uint8Array(size);let offset=0;for(const c of chunks){b.set(c,offset);offset+=c.length;}return {payload:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b)),receivedAt:new Date().toISOString()};}catch(e){data.delete(key);blockedUntil=Math.max(blockedUntil,Date.now()+60000);throw e instanceof MarketReaderError?e:new MarketReaderError('YAHOO_INTRADAY_UNAVAILABLE');}finally{active--;await response?.body?.cancel().catch(()=>{});}})();hit={at:now,task};data.set(key,hit);while(data.size>32)data.delete(data.keys().next().value!);
 }
 let value;try{const received=await hit.task;value={...parseYahooPublishedIntraday(received.payload,symbol,market,interval),fetchedAt:received.receivedAt};}catch(e){data.delete(key);throw e instanceof MarketReaderError?e:new MarketReaderError(e instanceof Error&&/^INTRADAY_[A-Z_]+$/.test(e.message)?e.message:'YAHOO_INTRADAY_INVALID');}
 if(trusted?.dataDate&&value.dataDate<trusted.dataDate)throw new MarketReaderError('INTRADAY_DATE_REGRESSION');assertIntradayPublication(value,trusted?.source===value.source?trusted:undefined);return {...value,sourceStatus:'verified-yahoo-fallback',fallbackReason:'FUGLE_LIVE_READ_DISABLED_OR_NOT_CONFIGURED'};
}

const retained=new Map<string,any>();
export async function yahooPublishedIntraday(symbol:string,market:string,interval:15|60,trusted?:any,transport:typeof fetch=fetch){
 const key=market+':'+symbol+':'+interval,old=retained.get(key)||trusted;
 try{const value=await readYahooPublishedIntraday(symbol,market,interval,old,transport);retained.set(key,value);while(retained.size>64)retained.delete(retained.keys().next().value!);return value;}catch(e){if(old){assertIntradayPublication(old);return {...old,stale:true,refreshFailed:true,autoRetry:false,sourceStatus:'retained-yahoo-fallback',errorCode:e instanceof MarketReaderError?e.code:'YAHOO_INTRADAY_UNAVAILABLE'};}throw e;}
}
