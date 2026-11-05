'use client';
import {degradedAnalysisValid} from './stock-analysis-data';
import {incompleteMarketData} from './institutional-cache-policy';
import {apiErrorMessage} from './client-api-error';
import {validateDataset} from './dataset-validation';
import {validateLiveQuote} from './live-market';
import {latestCompletedDate} from './data-integrity';
const cache=new Map<string,{at:number;data:any}>(),pending=new Map<string,Promise<any>>();
const summaryKey=(id:string)=>`stock-summary-v76:${id}`;
const fullKey=(id:string)=>`stock-public-detail-v76:${id}`;
export const isTrustedStockPayload=(data:any)=>data?.id&&data.bars?.length&&data.datasets?.rawPrice?.validation?.valid!==false&&!data.datasets?.rawPrice?.validation?.publicationFailed&&validateDataset('rawPrice',data.bars,{symbol:data.id,market:data.market}).valid;
export function isTrustedStockSummary(data:any){if(isTrustedStockPayload(data))return true;try{const quote=validateLiveQuote(data?.quote||data?.latestOfficialQuote);return data?.summaryOnly===true&&quote.id===data.id&&quote.market===data.market&&(quote.canonical===true||quote.provider==='mis-personal'&&quote.quoteType==='official-live'&&quote.canonical===false);}catch{return false;}}
function put(key:string,data:any,persist=false){
 const old=cache.get(key);if(incompleteMarketData(data)){cache.delete(key);if(persist&&typeof sessionStorage!=='undefined')try{sessionStorage.removeItem('stock-lens-public-cache:'+key);}catch{}return;}if(key.startsWith('stock-public-detail-v76:')&&!isTrustedStockPayload(data))return;
 if(!(isTrustedStockPayload(data)||isTrustedStockSummary(data))||old?.data.priceDataDate&&data.priceDataDate&&data.priceDataDate<old.data.priceDataDate)return;
 const entry={at:Date.now(),data};cache.set(key,entry);
 if(cache.size>30)cache.delete(cache.keys().next().value!);
 if(persist&&typeof sessionStorage!=='undefined')try{sessionStorage.setItem('stock-lens-public-cache:'+key,JSON.stringify(entry));}catch{}
}
function get(key:string,persist=false){
 let hit=cache.get(key);if(!hit&&persist&&typeof sessionStorage!=='undefined')try{const item=JSON.parse(sessionStorage.getItem('stock-lens-public-cache:'+key)||'null');if(item&&Date.now()-item.at<24*3600000&&isTrustedStockSummary(item.data)){hit=item;cache.set(key,item);}}catch{}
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
export function stockQuery(key:string,url:string,init:RequestInit={},ttl=0,validator:(data:any)=>boolean=()=>true){
 const hit=cache.get(key);if(ttl&&hit&&!incompleteMarketData(hit.data)&&Date.now()-hit.at<ttl)return Promise.resolve(hit.data);
 if(pending.has(key))return pending.get(key)!;
 const task=fetch(url,init).then(async r=>{const data=await r.json();if(!r.ok)throw Object.assign(Error(apiErrorMessage(data,'資料暫時無法取得')),{status:r.status,nextRetryAt:data.nextRetryAt||null,sourceStatus:data.sourceStatus||null,errorCode:typeof data.errorCode==='string'&&/^[A-Z0-9_]{1,80}$/.test(data.errorCode)?data.errorCode:null,upstreamStatus:typeof data.upstreamStatus==='number'?data.upstreamStatus:null});if(!validator(data))throw Error('資料驗證未通過，保留最近有效資料');if(ttl&&!incompleteMarketData(data))cache.set(key,{at:Date.now(),data});else cache.delete(key);return data;}).finally(()=>pending.delete(key));pending.set(key,task);return task;
}
export function stockSummary(id:string,force=false){
 const key=summaryKey(id),hit=cache.get(key);
 if(!force&&hit&&Date.now()-hit.at<30_000)return Promise.resolve(hit.data);
 return stockQuery(stockRequestKey(id,force?'summary-refresh':'summary'), '/api/stock-summary?id='+encodeURIComponent(id),{cache:force?'reload':'default'},0,isTrustedStockSummary).then(data=>{put(key,data,true);return data;});
}
export function stockRequestKey(id:string,dataset:string,effectiveDate=latestCompletedDate(),scope='public'){return `${scope}:v76:${id}:${dataset}:${effectiveDate}`;}

/** A readable failure envelope is never a trusted/cacheable completed analysis. */
export function isReadableStockResponse(data:Parameters<typeof degradedAnalysisValid>[0]){return isTrustedStockPayload(data)||isTrustedStockSummary(data)||degradedAnalysisValid(data,String(data?.id||''),String(data?.market||''),String((data?.quote as {tradeDate?:string})?.tradeDate||(data?.bars as {date:string}[])?.at(-1)?.date||latestCompletedDate()));}
