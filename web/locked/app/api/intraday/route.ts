import {withLockedApi} from '@/lib/locked-request-access';
import {intradayRetry,INTRADAY_RETRY_CONFIG,INTRADAY_SAFE_HOLD,INTRADAY_CACHE_MS,intradaySource,intradayFailure,intradayErrorMessage,fugle429FallbackEnabled,yahooRateLimited} from '@/lib/intraday-source-policy';
import {tryFugle60m} from '@/lib/server-fugle-60m';
import {hourlyIndicators} from '@/lib/cdp-resonance';
import {fugleCacheFresh} from '@/lib/fugle-60m';
import {readSourceIntraday} from '@/lib/fundamental-read-transport';
import {env,waitUntil} from 'cloudflare:workers';
import catalog from '@/lib/data/stocks.json';
import {readSnapshot,writeSnapshot} from '@/lib/server-snapshot';
import {locked} from '@/lib/site-mode';
import {parseYahooIntraday,assertIntradayPublication} from '@/lib/intraday-candles';
const intradayEnv=env as {FUGLE_API_KEY?:string;PREMIUM_DATA_UPSTREAM?:string;INTRADAY_SOURCE?:string;INTRADAY_FUGLE_FALLBACK?:string;INTRADAY_FUGLE_CONTRACT?:string};
const selectedSource=intradaySource(intradayEnv.INTRADAY_SOURCE);
const fugleFallback=selectedSource==='yahoo'&&fugle429FallbackEnabled(intradayEnv.INTRADAY_FUGLE_FALLBACK,intradayEnv.INTRADAY_FUGLE_CONTRACT);
const pending=new Map<string,Promise<any>>();
const providerKey='intraday:provider-backoff';
async function cooldown(symbol:string){const states=await Promise.all([readSnapshot<any>(providerKey),readSnapshot<any>('intraday:retry:'+symbol)]);return states.map(s=>s?.data).filter(s=>s&&Date.parse(s.nextRetryAt)>Date.now()).sort((a,b)=>Date.parse(b.nextRetryAt)-Date.parse(a.nextRetryAt))[0]||null;}
function deferred(state:any){return Object.assign(Error('INTRADAY_SOURCE_DEFERRED'),{retry:state});}
// A 28-calendar-day window matches the reported external test's span; access is
// still credential/plan-specific. No second Yahoo call after entering this path.
async function rateLimitFallback(symbol:string,market:string,yahooState:any){
 let failed:any=null;
 const value=await tryFugle60m(symbol,market,intradayEnv.FUGLE_API_KEY,{maxAttempts:1,historyDays:27,onFailure:state=>{failed=state;}});
 if(value)return value;
 throw Object.assign(Error('INTRADAY_FUGLE_FALLBACK_FAILED'),{retry:failed||yahooState});
}
async function refresh(symbol:string,market:string){
 if(pending.has(symbol))return pending.get(symbol)!;
 const task=(async()=>{if(intradayEnv.PREMIUM_DATA_UPSTREAM){const next=await readSourceIntraday(symbol),old=await readSnapshot('intraday60:'+symbol);assertIntradayPublication(next,old);await writeSnapshot('intraday60:'+symbol,next,next.dataDate);return next;}if(selectedSource==='fugle'){const fugle=await tryFugle60m(symbol,market,intradayEnv.FUGLE_API_KEY);if(fugle)return fugle;}const backoff=await cooldown(symbol);if(backoff){if(fugleFallback&&yahooRateLimited(backoff))return rateLimitFallback(symbol,market,backoff);throw deferred(backoff);}if(pending.size>INTRADAY_RETRY_CONFIG.concurrency)throw deferred(intradayRetry(503,null));const suffix=market==='上櫃'?'TWO':'TW';let response:Response;try{response=await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}.${suffix}?range=1mo&interval=5m&includePrePost=false`,{headers:{Accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(12000)});}catch(e){if(e instanceof TypeError)throw Error('INTRADAY_NETWORK_ERROR');throw e;}if(!response.ok){if(response.status===422){let body:unknown;try{body=await response.json();}catch{}try{parseYahooIntraday(body,symbol,market);}catch(e){if(e instanceof Error&&['INTRADAY_RANGE_UNAVAILABLE','INTRADAY_PROVIDER_SYMBOL_INVALID'].includes(e.message))throw Object.assign(e,{providerHttpStatus:response.status});}}const retry={...intradayFailure(Error('INTRADAY_SOURCE_HTTP_'+response.status)),nextRetryAt:intradayRetry(response.status,response.headers.get('retry-after')).nextRetryAt};await writeSnapshot(providerKey,retry,null);if(response.status===429&&fugleFallback)return rateLimitFallback(symbol,market,retry);throw Object.assign(Error('INTRADAY_SOURCE_HTTP_'+response.status),{retry});}let next:ReturnType<typeof parseYahooIntraday>;try{let payload:unknown;try{payload=await response.json();}catch(e){if(e instanceof SyntaxError)throw Error('INTRADAY_JSON_INVALID');if(e instanceof TypeError)throw Error('INTRADAY_NETWORK_ERROR');throw e;}next=parseYahooIntraday(payload,symbol,market);}catch(e){if(e instanceof Error)throw Object.assign(e,{providerHttpStatus:response.status});throw e;}const key='intraday60:'+symbol;
  const old=await readSnapshot(key);assertIntradayPublication(next,old);await writeSnapshot(key,next,next.dataDate);const completed=next.bars.filter(b=>!b.provisional&&b.completeness==='complete');console.info('intraday_yahoo_success',{symbol,httpStatus:response.status,bars:next.bars.length,completedBars:completed.length,dataDate:next.dataDate,source:next.source,cachePublished:true,ma60:hourlyIndicators(completed).ma.MA60.at(-1)??null});return next;
 })().catch(async e=>{if(!e.retry){const retry=intradayFailure(e);await writeSnapshot(retry.status==='source_timeout'?providerKey:'intraday:retry:'+symbol,retry,null).catch(()=>{});e.retry=retry;}throw e;}).finally(()=>pending.delete(symbol));pending.set(symbol,task);return task;
}
async function GETImpl(req:Request){
 const u=new URL(req.url),symbol=u.searchParams.get('id')||'',stock=catalog.stocks.find(s=>s.id===symbol),headers={'Cache-Control':'private, no-store'};
 if(!stock)return Response.json({error:'股號格式錯誤'},{status:400,headers});
 try{
  const stored=await readSnapshot<any>('intraday60:'+symbol);
  if(locked()){const m=await import('@/lib/membership');await m.canReadStock(req,symbol,(await readSnapshot<any>('stock:'+symbol))?.dataDate||stored?.dataDate||null);}
  let trusted:any=null;if(stored)try{assertIntradayPublication(stored.data);if(stored.data.symbol===symbol&&stored.data.market===stock.market)trusted=stored.data;}catch{}
  // Stop all provider/upstream traffic while production minute data is unverified.
  // Keep the member guard above this branch and never mutate trusted snapshots.
  if(INTRADAY_SAFE_HOLD)return Response.json(trusted
   ?{...trusted,stale:true,needsRefresh:false,refreshFailed:true,safeHold:true,autoRetry:false,sourceStatus:'source_unavailable',cacheStatus:'snapshot'}
   :{symbol,bars:[],status:'unavailable',safeHold:true,autoRetry:false,sourceStatus:'source_unavailable',error:'資料來源暫不可用'},
   {status:trusted?200:503,headers});
  const cacheFresh=trusted&&(trusted.source==='fugle'?fugleCacheFresh(trusted):Date.now()-stored!.updatedAt<INTRADAY_CACHE_MS);
  if(trusted&&(u.searchParams.get('refresh')!=='1'||cacheFresh)){
   const deferredState=cacheFresh?null:await cooldown(symbol),needsRefresh=!cacheFresh&&(selectedSource==='yahoo'||!!intradayEnv.FUGLE_API_KEY||!!intradayEnv.PREMIUM_DATA_UPSTREAM)&&(!deferredState||fugleFallback&&yahooRateLimited(deferredState))&&Date.now()-stored!.updatedAt>INTRADAY_CACHE_MS;
   if(needsRefresh)waitUntil(refresh(symbol,stock.market).catch(()=>{}));
   return Response.json({...trusted,needsRefresh,cacheStatus:'snapshot',stale:needsRefresh||!!deferredState,...(deferredState?{refreshFailed:true,nextRetryAt:deferredState.nextRetryAt,sourceStatus:deferredState.status}:{})},{headers});
  }
  try{const value=await refresh(symbol,stock.market);return Response.json({...value,stale:!!value.stale},{headers});}
  catch(e:any){const retry=e.retry||await cooldown(symbol);console.error('intraday_source_unavailable',{symbol,errorCode:retry?.errorCode||'INTRADAY_UPSTREAM_UNAVAILABLE',httpStatus:retry?.httpStatus??null});const state={nextRetryAt:retry?.nextRetryAt||null,sourceStatus:retry?.status||'source_unavailable',errorCode:retry?.errorCode||null,providerHttpStatus:retry?.httpStatus??null,source:trusted?.source||retry?.source||'Yahoo Finance 5m OHLCV'};return Response.json(trusted?{...trusted,...state,stale:true,refreshFailed:true}:{symbol,bars:[],status:'unavailable',...state,autoRetry:false,error:intradayErrorMessage(state)},{status:trusted?200:503,headers});}
 }catch(e){if(locked()){const m=await import('@/lib/membership');if(e instanceof m.AccessError)return m.failure(e);}return Response.json({error:'分時資料暫時無法取得',sourceStatus:'backend_error',errorCode:'INTRADAY_BACKEND_ERROR'},{status:503,headers});}
}

export const GET=withLockedApi(GETImpl);
