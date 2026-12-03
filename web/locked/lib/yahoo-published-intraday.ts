import {parseYahooPublishedIntraday,parseYahooHour,assertIntradayPublication} from './intraday-candles';
import {MarketReaderError} from './market-reader-protocol';
const data=new Map<string,{at:number;pending:boolean;task:Promise<any>}>(),blocked=new Map<string,number>();let active=0,node=0;const recent:number[]=[];
const agent='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
/** Bounded host fallback, one raw series shared by15/60; explicit refresh bypasses failure cooldown. */
async function raw(symbol:string,market:string,transport:typeof fetch,force:boolean,mode:'hour'|'fine'|'any'='any'){
 const key=market+':'+symbol+(mode==='any'?'':':'+mode),now=Date.now(),hit=data.get(key);if(hit&&(hit.pending||!force&&now-hit.at<300000))return hit.task;
 while(recent.length&&recent[0]<now-60000)recent.shift();if(active>=2||recent.length>=20)throw new MarketReaderError('YAHOO_INTRADAY_RATE_BUDGET');
 const hosts=node++%2?['query2.finance.yahoo.com','query1.finance.yahoo.com']:['query1.finance.yahoo.com','query2.finance.yahoo.com'];active++;recent.push(now);
 const entry={at:now,pending:true,task:Promise.resolve(null) as Promise<any>};
 entry.task=(async()=>{let last:unknown=new MarketReaderError('YAHOO_INTRADAY_COOLDOWN');const refused=new Set<string>();
 try{for(const granularity of mode==='hour'?['60m']:mode==='fine'?['5m']:['5m','15m'])for(const host of hosts){if(refused.has(host)||!force&&(blocked.get(host)||0)>Date.now())continue;let response:Response|undefined;
 try{response=await transport('https://'+host+'/v8/finance/chart/'+symbol+(market==='上櫃'?'.TWO':'.TW')+'?range=1mo&interval='+granularity+'&includePrePost=false',{redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(5000),headers:{Accept:'application/json','User-Agent':agent,'Accept-Language':'zh-TW,zh;q=0.9,en;q=0.8'}});
 if(!response.ok){if([401,403,429].includes(response.status)){refused.add(host);blocked.set(host,Date.now()+60000);}throw new MarketReaderError('YAHOO_INTRADAY_HTTP_'+response.status,503,response.status);}
 const reader=response.body?.getReader();if(!reader)throw new MarketReaderError('YAHOO_INTRADAY_EMPTY');const chunks:Uint8Array[]=[];let size=0;try{for(;;){const row=await reader.read();if(row.done)break;size+=row.value.length;if(size>2000000)throw new MarketReaderError('YAHOO_INTRADAY_SIZE_LIMIT');chunks.push(row.value);}}finally{await reader.cancel().catch(()=>{});}const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}const payload=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(mode==='hour')parseYahooHour(payload,symbol,market);else parseYahooPublishedIntraday(payload,symbol,market,mode==='fine'?5:15);blocked.delete(host);return {payload,receivedAt:new Date().toISOString(),host};
 }catch(e){last=e;}finally{await response?.body?.cancel().catch(()=>{});}}
 throw last instanceof MarketReaderError?last:new MarketReaderError(last instanceof Error&&/^INTRADAY_[A-Z_]+$/.test(last.message)?last.message:'YAHOO_INTRADAY_UNAVAILABLE');
 }catch(e){data.delete(key);throw e;}finally{active--;entry.pending=false;}})();data.set(key,entry);entry.task=entry.task.catch(e=>{if(data.get(key)===entry)data.delete(key);throw e;});while(data.size>32)data.delete(data.keys().next().value!);return entry.task;
}
const retained=new Map<string,any>();
export async function yahooPublishedIntraday(symbol:string,market:string,interval:5|15|60,trusted?:any,transport:typeof fetch=fetch,force=false){
 if(!/^\d{4,6}$/.test(symbol)||!['上市','上櫃'].includes(market))throw new MarketReaderError('YAHOO_INTRADAY_IDENTITY_INVALID',400);
 const key=market+':'+symbol+':'+interval,old=retained.get(key)||trusted;
 try{const received=await raw(symbol,market,transport,force,interval===5?'fine':'any'),value={...parseYahooPublishedIntraday(received.payload,symbol,market,interval),fetchedAt:received.receivedAt,providerHost:received.host,sourceStatus:'verified-yahoo-fallback'};assertIntradayPublication(value,old?.source===value.source?old:undefined);retained.set(key,value);while(retained.size>64)retained.delete(retained.keys().next().value!);return value;}
 catch(e){if(old){assertIntradayPublication(old);return {...old,stale:true,refreshFailed:true,autoRetry:false,sourceStatus:'retained-yahoo-fallback',errorCode:e instanceof MarketReaderError?e.code:'YAHOO_INTRADAY_UNAVAILABLE'};}throw e;}
}

export async function yahooResonanceHour(symbol:string,market:string,force=false){
 const received=await raw(symbol,market,fetch,force,'hour');
 return parseYahooHour(received.payload,symbol,market,new Date(received.receivedAt));
}
