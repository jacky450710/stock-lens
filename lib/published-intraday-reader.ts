// Read-only Source intraday capability: opt-in, one request, no Yahoo, no D1 writes.
// @ts-expect-error Hosting supplies Workers runtime bindings.
import {env} from 'cloudflare:workers';
import {assertIntradayPublication} from './intraday-candles';
import {requestFugle60m,fugleCacheFresh,type Fugle60mSnapshot} from './fugle-60m';
import {MarketReaderError} from './market-reader-protocol';
const cached=new Map<string,Fugle60mSnapshot>(),pending=new Map<string,Promise<Fugle60mSnapshot>>(),requests:number[]=[];
let cooldownUntil=0,cooldownCode='FUGLE_COOLDOWN';
/** An existing Secret is not proof of provider entitlement. All gates default off. */
export async function publishedIntraday(symbol:string,market:string,stored:any){
 let trusted:any=null;if(stored)try{assertIntradayPublication(stored);if(stored.symbol===symbol&&stored.market===market)trusted=stored;}catch{}
 const key=market+':'+symbol,hit=cached.get(key);if(hit&&fugleCacheFresh(hit))return hit;if(trusted&&fugleCacheFresh(trusted))return trusted;
 if((env as any).MARKET_INTRADAY_LIVE_ENABLED!=='1'||(env as any).INTRADAY_FUGLE_CONTRACT!=='lots-start-regular-v1'){
  if(trusted)return {...trusted,stale:true,needsRefresh:false,sourceStatus:'published_only',autoRetry:false};
  throw new MarketReaderError('MARKET_READER_INTRADAY_NOT_PUBLISHED');
 }
 if(!(env as any).FUGLE_API_KEY)throw new MarketReaderError('FUGLE_NOT_CONFIGURED');
 if(Date.now()<cooldownUntil){if(trusted)return {...trusted,stale:true,refreshFailed:true,errorCode:cooldownCode,autoRetry:false};throw new MarketReaderError(cooldownCode);}
 if(pending.has(key))return pending.get(key)!;if(pending.size>=2)throw new MarketReaderError('FUGLE_CONCURRENCY_LIMIT');
 const task=(async()=>{const now=Date.now();while(requests.length&&requests[0]<=now-60000)requests.shift();if(requests.length>=10)throw new MarketReaderError('FUGLE_LOCAL_RATE_LIMIT');requests.push(now);
 const result=await requestFugle60m({key:(env as any).FUGLE_API_KEY,symbol,market,maxAttempts:1,historyDays:28});
 if(!result.ok){cooldownUntil=Math.max(Date.now()+60000,Date.parse(result.retry.nextRetryAt));cooldownCode=result.reason;console.info(JSON.stringify({event:'source_intraday_rejected',symbol,errorCode:result.reason,httpStatus:result.retry.httpStatus,autoRetry:false}));if(trusted)return {...trusted,stale:true,refreshFailed:true,errorCode:result.reason,autoRetry:false};throw new MarketReaderError(result.reason,503,result.retry.httpStatus);}
 assertIntradayPublication(result.snapshot,trusted?{data:trusted}:undefined);if(cached.size>=50)cached.delete(cached.keys().next().value!);cached.set(key,result.snapshot);
 console.info(JSON.stringify({event:'source_intraday_verified',symbol,httpStatus:200,count:result.snapshot.bars.length,date:result.snapshot.dataDate,persistence:'memory-only'}));return result.snapshot;
 })().finally(()=>pending.delete(key));pending.set(key,task);return task;
}
