import {requestFugleCandles} from './fugle-60m';
// @ts-expect-error Hosting supplies Workers runtime bindings.
import {env} from 'cloudflare:workers';
import catalog from './data/stocks.json';
import {fugleOtcRequest,normalizeFugleOtcSnapshot,fugleOtcDisplayAllowed,fugleOtcProbeSummary} from './fugle-otc';
const stocks=new Map(catalog.stocks.map(s=>[s.id,s]));let pending:Promise<any>|null=null,until=0,last:any=null;
/** Explicit bounded entitlement test. Returns metadata only, never quotations or keys.
 * Snapshot denial permits exactly ONE specified-symbol test, not a market sweep. */
export async function probeFugleOtc(){
 if(last&&Date.now()<until)return last;if(pending)return pending;
 pending=(async()=>{const key=(env as any).FUGLE_API_KEY;if(!key)return {errorCode:'FUGLE_NOT_CONFIGURED',requests:[],displayAuthorized:false};
  const snapshot=await fugleOtcRequest(key),results=[fugleOtcProbeSummary(snapshot)];
  if([200,403].includes(snapshot.httpStatus)){const quote=await fugleOtcRequest(key,'6173');results.push(fugleOtcProbeSummary(quote,'6173'));if([200,403].includes(quote.httpStatus)){const history=await requestFugleCandles({key,symbol:'6173',market:'上櫃',interval:60,historyDays:28,maxAttempts:1});results.push({endpoint:'historical/candles',symbol:'6173',httpStatus:history.ok?200:history.retry.httpStatus,errorCode:history.ok?null:history.reason,date:history.ok?history.snapshot.dataDate:null,market:history.ok?'OTC':null,recordCount:history.ok?history.snapshot.bars.length:0,fields:history.ok?['date','open','high','low','close','volume']:[],displayAuthorized:false,persisted:false});}}
  const result={requests:results,displayAuthorized:false,licensingStatus:'not-confirmed',persisted:false,autoRetry:false};
  for(const item of results)console.info(JSON.stringify({event:'source_fugle_otc_capability',...item}));return result;
 })().catch(()=>({errorCode:'FUGLE_OTC_PROBE_FAILED',displayAuthorized:false,autoRetry:false,persisted:false})).then(value=>{last=value;until=Date.now()+600000;return value;}).finally(()=>{pending=null;});return pending;
}
let fallbackPending:Promise<any>|null=null,fallbackUntil=0,fallback:any=null;
export async function sourceFugleOtcFallback(){
 if(!fugleOtcDisplayAllowed(env as any))return null;
 if(Date.now()<fallbackUntil)return fallback;if(fallbackPending)return fallbackPending;
 fallbackPending=(async()=>{const response=await fugleOtcRequest((env as any).FUGLE_API_KEY||'');if(!response.data)return null;return {...normalizeFugleOtcSnapshot(response.data,stocks),source:'https://api.fugle.tw/marketdata/v1.0/stock/snapshot/quotes/OTC',fetchedAt:new Date().toISOString()};})().catch(()=>null).then(value=>{fallback=value;fallbackUntil=Date.now()+(value?60000:600000);return value;}).finally(()=>{fallbackPending=null;});return fallbackPending;
}
