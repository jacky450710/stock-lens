import {r2PublishedIntraday} from './r2-intraday-reader';
import {yahooPublishedIntraday,yahooResonanceHour} from './yahoo-published-intraday';
import {isListedEtfPriceSymbol} from './official-price-history';
import {latestCompletedDate} from './data-integrity';
import {intradayLiveEnabled} from './intraday-live-gate';
// Read-only intraday: licensed Fugle when configured, validated Yahoo aggregation otherwise; no D1 writes.
// @ts-expect-error Hosting supplies Workers runtime bindings.
import {env} from 'cloudflare:workers';
import {assertIntradayPublication,completedHourBars,mergeResonanceHour} from './intraday-candles';
import {requestFugleCandles,fugleCacheFresh,type Fugle60mSnapshot} from './fugle-60m';
import {MarketReaderError} from './market-reader-protocol';
const cached=new Map<string,Fugle60mSnapshot>(),pending=new Map<string,Promise<Fugle60mSnapshot>>(),requests:number[]=[];
let cooldownUntil=0,cooldownCode='FUGLE_COOLDOWN';
/** An existing Secret is not proof of provider entitlement. All gates default off. */
export async function publishedIntraday(symbol:string,market:string,stored:any,interval:5|15|60=60,force=false,publishedOnly=false,resonance=false){
 // NAS publishes 15m and 60m. Only bona fide 5m provider observations qualify.
 if(interval===5){
  const vars=env as any;
  if(publishedOnly||vars.MARKET_INTRADAY_LIVE_ENABLED==='0'||vars.MARKET_INTRADAY_YAHOO_FALLBACK==='0')
   throw new MarketReaderError('INTRADAY_FINE_INTERVAL_REQUIRED');
  return yahooPublishedIntraday(symbol,market,5,undefined,fetch,force);
 }
 const savedR2=await r2PublishedIntraday(symbol,market,interval,force).catch(()=>null);
 const r2=savedR2&&savedR2.targetTradeDate&&savedR2.dataDate<savedR2.targetTradeDate?
  {...savedR2,stale:true,errorCode:'MINUTE_PUBLISHED_DATE_STALE'}:savedR2;
 let trusted:any=null;
 if(stored)try{assertIntradayPublication(stored);if(stored.symbol===symbol&&stored.market===market&&(interval===15?stored.intervalMinutes===15:stored.intervalMinutes!==15))trusted=stored;}catch{}
 if(resonance&&interval===60){
  const available=r2&&completedHourBars(r2).length?r2:trusted;
  if(completedHourBars(available).length>=60)return available;
  if((env as any).MARKET_INTRADAY_YAHOO_FALLBACK==='0'){
   if(available)return available;
   throw new MarketReaderError('R2_INTRADAY_NOT_PUBLISHED');
  }
  try{
   const hour=await yahooResonanceHour(symbol,market,force);
   const supplemented=mergeResonanceHour(hour,r2&&completedHourBars(r2).length?r2:null);
   return completedHourBars(supplemented).length>completedHourBars(available).length?supplemented:available;
  }catch(error){
   if(available&&completedHourBars(available).length>=3)return available;
   try{
    const aggregate=await yahooPublishedIntraday(symbol,market,60,available,fetch,force);
    if(completedHourBars(aggregate).length>completedHourBars(available).length)return aggregate;
   }catch{}
   if(available)return available;
   throw error;
  }
 }
 if(r2&&(!r2.stale||!force||publishedOnly))return r2;
 if(r2&&(!trusted||r2.dataDate>=trusted.dataDate))trusted=r2;
 const key=market+':'+symbol+':'+interval,hit=cached.get(key);if(!force&&hit&&fugleCacheFresh(hit))return hit;if(!force&&trusted&&fugleCacheFresh(trusted))return trusted;
 // Listed ETFs may have no NAS minute shard; only their missing-shard chart uses the
 // existing bounded fallback instead of blocking at the published-only checkpoint.
 const missingListedEtf=publishedOnly&&!hit&&!trusted&&isListedEtfPriceSymbol(symbol,market);
 if(publishedOnly&&!missingListedEtf){if(hit||trusted)return {...(hit||trusted),stale:true};throw new MarketReaderError('R2_INTRADAY_NOT_PUBLISHED');}
 if(!intradayLiveEnabled(env as any)||!(env as any).FUGLE_API_KEY){
  const vars=env as any;if(vars.MARKET_INTRADAY_LIVE_ENABLED!=='0'&&vars.MARKET_INTRADAY_YAHOO_FALLBACK!=='0')try{const updated=await yahooPublishedIntraday(symbol,market,interval,trusted,fetch,force);
   if(r2?.stale&&updated.dataDate<r2.targetTradeDate)return {...(updated.dataDate>=r2.dataDate?updated:r2),stale:true,targetTradeDate:r2.targetTradeDate,errorCode:'MINUTE_PUBLISHED_DATE_STALE'};
   const targetDate=latestCompletedDate();
   return missingListedEtf?{...updated,stale:updated.stale||updated.dataDate<targetDate,targetTradeDate:targetDate}:updated;
  }catch(e){if(trusted)return {...trusted,stale:true,refreshFailed:true,autoRetry:false,errorCode:e instanceof MarketReaderError?e.code:'YAHOO_INTRADAY_UNAVAILABLE'};throw e;}
  if(trusted)return {...trusted,stale:true,needsRefresh:false,sourceStatus:'published_only',autoRetry:false};
  throw new MarketReaderError('FUGLE_LIVE_READ_DISABLED');
 }
 if(!(env as any).FUGLE_API_KEY)throw new MarketReaderError('FUGLE_NOT_CONFIGURED');
 if(!force&&Date.now()<cooldownUntil){if(trusted)return {...trusted,stale:true,refreshFailed:true,errorCode:cooldownCode,autoRetry:false};throw new MarketReaderError(cooldownCode);}
 if(pending.has(key))return pending.get(key)!;if(pending.size>=2)throw new MarketReaderError('FUGLE_CONCURRENCY_LIMIT');
 const task=(async()=>{const now=Date.now();while(requests.length&&requests[0]<=now-60000)requests.shift();if(requests.length>=10)throw new MarketReaderError('FUGLE_LOCAL_RATE_LIMIT');requests.push(now);
 const result=await requestFugleCandles({interval,key:(env as any).FUGLE_API_KEY,symbol,market,maxAttempts:1,historyDays:28});
 if(!result.ok){cooldownUntil=Math.max(Date.now()+60000,Date.parse(result.retry.nextRetryAt));cooldownCode=result.reason;console.info(JSON.stringify({event:'source_intraday_rejected',symbol,interval,errorCode:result.reason,httpStatus:result.retry.httpStatus,validationDetails:result.validationDetails,autoRetry:false}));if(trusted)return {...trusted,stale:true,refreshFailed:true,errorCode:result.reason,autoRetry:false};throw new MarketReaderError(result.reason,503,result.retry.httpStatus);}
 assertIntradayPublication(result.snapshot,trusted?{data:trusted}:undefined);if(cached.size>=50)cached.delete(cached.keys().next().value!);cached.set(key,result.snapshot);
 console.info(JSON.stringify({event:'source_intraday_verified',symbol,interval,httpStatus:200,count:result.snapshot.bars.length,date:result.snapshot.dataDate,firstTimestamp:result.snapshot.bars[0].startTime,lastTimestamp:result.snapshot.bars.at(-1)?.startTime,volumeUnit:'shares',endpoint:'historical/candles',persistence:'memory-only'}));return result.snapshot;
 })().finally(()=>pending.delete(key));pending.set(key,task);return task;
}
