'use client';
import {degradedAnalysisValid} from './stock-analysis-data';
import {incompleteMarketData} from './institutional-cache-policy';
import {readApiJson} from './client-api-error';
import {validateDataset} from './dataset-validation';
import {validateLiveQuote} from './live-market';
import {latestCompletedDate} from './data-integrity';
const cache=new Map<string,{at:number;data:any}>();
const pending=new Map<string,{task:Promise<any>;signal?:AbortSignal|null}>();
export const STOCK_SEARCH_DEBOUNCE=175;
export const STOCK_TRADING_DAY_TTL=24*3600_000;
function cacheEntry(key:string,entry:{at:number;data:any}){
 cache.delete(key);
 cache.set(key,entry);
 while(cache.size>64)cache.delete(cache.keys().next().value!);
}
export function waitForStockSelection(signal:AbortSignal){
 if(signal.aborted)return Promise.resolve();
 return new Promise<void>(resolve=>{
  const finish=()=>{clearTimeout(timer);signal.removeEventListener('abort',finish);resolve();};
  const timer=setTimeout(finish,STOCK_SEARCH_DEBOUNCE);
  signal.addEventListener('abort',finish,{once:true});
 });
}
const summaryKey=(id:string)=>`stock-summary-v76:${id}`;
const fullKey=(id:string)=>`stock-public-detail-v76:${id}`;
export const isTrustedStockPayload=(data:any)=>data?.id&&data.bars?.length&&data.datasets?.rawPrice?.validation?.valid!==false&&!data.datasets?.rawPrice?.validation?.publicationFailed&&validateDataset('rawPrice',data.bars,{symbol:data.id,market:data.market}).valid;
export function isTrustedStockSummary(data:any){if(isTrustedStockPayload(data))return true;try{const quote=validateLiveQuote(data?.quote||data?.latestOfficialQuote);return data?.summaryOnly===true&&quote.id===data.id&&quote.market===data.market&&(quote.canonical===true||quote.provider==='mis-personal'&&quote.quoteType==='official-live'&&quote.canonical===false);}catch{return false;}}
function put(key:string,data:any,persist=false){
 const old=cache.get(key);if(incompleteMarketData(data)){cache.delete(key);if(persist&&typeof sessionStorage!=='undefined')try{sessionStorage.removeItem('stock-lens-public-cache:'+key);}catch{}return;}if(key.startsWith('stock-public-detail-v76:')&&!isTrustedStockPayload(data))return;
 if(!(isTrustedStockPayload(data)||isTrustedStockSummary(data))||old?.data.priceDataDate&&data.priceDataDate&&data.priceDataDate<old.data.priceDataDate)return;
 const entry={at:Date.now(),data};cacheEntry(key,entry);
 if(persist&&typeof sessionStorage!=='undefined')try{sessionStorage.setItem('stock-lens-public-cache:'+key,JSON.stringify(entry));}catch{}
}
function get(key:string,persist=false){
 let hit=cache.get(key);if(!hit&&persist&&typeof sessionStorage!=='undefined')try{const item=JSON.parse(sessionStorage.getItem('stock-lens-public-cache:'+key)||'null');if(item&&Date.now()-item.at<24*3600000&&isTrustedStockSummary(item.data)){hit=item;cacheEntry(key,item);}}catch{}
 if(!hit)return null;if(incompleteMarketData(hit.data)){cache.delete(key);if(persist&&typeof sessionStorage!=='undefined')try{sessionStorage.removeItem('stock-lens-public-cache:'+key);}catch{}return null;}
 const stale=Date.now()-hit.at>30_000||(hit.data.priceDataDate||hit.data.bars?.at(-1)?.date||'')<latestCompletedDate();
 return {...hit.data,...(stale?{rawPriceStale:true,clientSnapshotStale:true,bars:hit.data.bars.map((b:any,i:number)=>i===hit!.data.bars.length-1?{...b,stale:true}:b),datasets:{...hit.data.datasets,rawPrice:{...hit.data.datasets?.rawPrice,stale:true,fallbackUsed:true}}}:{}),clientCacheAt:hit.at};
}
export function cachedStock(id:string,privateMode=false){return get(privateMode?summaryKey(id):fullKey(id),!privateMode)||get(summaryKey(id),true);}
export function rememberStock(data:any,privateMode=false){
 // Private analysis is never persisted or shared between member sessions. The
 // public summary is non-quota-gated; the POST remains mandatory for every load.
 if(!privateMode)put(fullKey(data.id),data,true);
}
export function stockQuery(key:string,url:string,init:RequestInit={},ttl=0,validator:(data:any)=>boolean=()=>true,retain:(data:any)=>boolean=()=>true,revalidate=false){
 const signal=init.signal;
 if(signal?.aborted)return Promise.reject(signal.reason);
 const hit=cache.get(key);
 if(!revalidate&&ttl&&hit&&!incompleteMarketData(hit.data)&&Date.now()-hit.at<ttl&&retain(hit.data))return Promise.resolve(hit.data);
 const active=pending.get(key);
 if(active&&active.signal===signal)return active.task;
 const task=fetch(url,init).then(async response=>{
  const data=await readApiJson(response);
  if(signal?.aborted)throw signal.reason;
  if(!validator(data))throw Error('資料驗證未通過，保留最近有效資料');
  if(ttl&&!incompleteMarketData(data)&&retain(data))cacheEntry(key,{at:Date.now(),data});
  else if(revalidate)cache.delete(key);
  return data;
 }).finally(()=>{if(pending.get(key)?.task===task)pending.delete(key);});
 pending.set(key,{task,signal});
 return task;
}
export function stockSummary(id:string,force=false){
 const key=summaryKey(id),hit=cache.get(key);
 if(!force&&hit&&Date.now()-hit.at<30_000)return Promise.resolve(hit.data);
 return stockQuery(stockRequestKey(id,force?'summary-refresh':'summary'), '/api/stock-summary?id='+encodeURIComponent(id),{cache:force?'reload':'default'},0,isTrustedStockSummary).then(data=>{put(key,data,true);return data;});
}
export function stockRequestKey(id:string,dataset:string,effectiveDate=latestCompletedDate(),scope='public'){return `${scope}:v76:${id}:${dataset}:${effectiveDate}`;}

/** A readable failure envelope is never a trusted/cacheable completed analysis. */
export function isReadableStockResponse(data:Parameters<typeof degradedAnalysisValid>[0]){return isTrustedStockPayload(data)||isTrustedStockSummary(data)||degradedAnalysisValid(data,String(data?.id||''),String(data?.market||''),String((data?.quote as {tradeDate?:string})?.tradeDate||(data?.bars as {date:string}[])?.at(-1)?.date||latestCompletedDate()));}
