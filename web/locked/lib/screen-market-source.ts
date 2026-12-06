import {parseMarketDay} from './screen-day-parser';
export {parseMarketDay} from './screen-day-parser';
import {readNasMarketSnapshot} from './nas-market-snapshot';
import {fetchOfficialJson} from './official-fetch';
import {marketReaderEnvironment} from './site-mode';
import {createNasObjectReader,nasHash} from './nas-institutional-reader';
import {readTodayMarketSummary} from './today-market-summary';
import {validDate,latestCompletedDate} from './data-integrity';
import type {MarketDay,ScreenBar} from './screen-batch-model';
const pending=new Map<string,Promise<any>>(),memory=new Map<string,{at:number;value:any}>();
const base='https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/__screen_batch/v3/';
export async function batchMemo<T>(key:string,read:()=>Promise<T>,valid:(v:any)=>boolean=()=>true):Promise<T>{const hit=memory.get(key);if(hit&&Date.now()-hit.at<900000)return hit.value;if(pending.has(key))return pending.get(key)!;const task=(async()=>{let disk:any;try{const r=await(globalThis as any).caches?.default?.match(base+encodeURIComponent(key));if(r){disk=await r.json();if(valid(disk.value)&&Date.now()-disk.at<900000){memory.set(key,disk);return disk.value;}}}catch{}try{const value=await read();if(!valid(value))throw Error('SCREEN_BATCH_EMPTY');const saved={at:Date.now(),value};memory.set(key,saved);while(memory.size>48)memory.delete(memory.keys().next().value!);try{await(globalThis as any).caches?.default?.put(base+encodeURIComponent(key),Response.json(saved,{headers:{'cache-control':'max-age=259200'}}));}catch{}return value;}catch(e){if(disk&&valid(disk.value)&&Date.now()-disk.at<259200000)return disk.value;throw e;}})().finally(()=>pending.delete(key));pending.set(key,task);return task;}
/** Cache only validated, site-wide dashboard data after the route's admission checks. */
export async function dashboardMemo<T>(screen:string,ttl:number,load:()=>Promise<T>,usable:(value:T)=>boolean,refresh=false):Promise<T>{
 const site=marketReaderEnvironment().STOCK_LENS_MODE==='locked'?'locked':'unlocked';
 const url=`https://stock-lens-${site}-jacky.pages.dev/__dashboard_data/v1/${encodeURIComponent(screen)}`;
 const freshKey=url+'#refresh',requestKey=refresh?freshKey:url;
 if(pending.has(freshKey))return pending.get(freshKey)!;
 const hit=memory.get(url);
 if(!refresh&&hit&&Date.now()-hit.at<ttl*1000)return hit.value;
 if(pending.has(requestKey))return pending.get(requestKey)!;
 const edge=(globalThis.caches as CacheStorage&{default?:Cache}|undefined)?.default;
 const canStore=()=>refresh||!pending.has(freshKey)&&memory.get(url)===hit;
 const task=(async()=>{
  if(!refresh)try{
   const response=await edge?.match(url);
   if(response){
    const entry=await response.json() as {at:number;value:T};
    if(Date.now()-entry.at<ttl*1000&&usable(entry.value)){
     if(canStore())memory.set(url,entry);
     return entry.value;
    }
   }
  }catch{}
  const value=await load();
  if(!usable(value)||!canStore())return value;
  const entry={at:Date.now(),value};
  memory.set(url,entry);
  while(memory.size>48)memory.delete(memory.keys().next().value!);
  try{await edge?.put(url,Response.json(entry,{headers:{'Cache-Control':`public, max-age=${ttl}`}}));}catch{}
  return value;
 })().finally(()=>pending.delete(requestKey));
 pending.set(requestKey,task);
 return task;
}
export const readCachedTodayMarketSummary=(date:string,refresh=false)=>dashboardMemo('market-summary:'+date,120,
 ()=>readTodayMarketSummary(date),value=>value.index!==null||value.foreign!==null,refresh);

/** Whole-market tables can include30k warrants. Bound bytes first, then filter ordinary4-digit shares. */
export async function readBatchJson(url:string,maxBytes=8_000_000,deadline?:AbortSignal){const u=new URL(url);if(u.protocol!=='https:'||!['www.twse.com.tw','openapi.twse.com.tw','www.tpex.org.tw'].includes(u.hostname))throw Error('SCREEN_BATCH_HOST_INVALID');const response=await fetchOfficialJsonForHost(url,{cache:'no-store',redirect:'manual',signal:deadline?AbortSignal.any([deadline,AbortSignal.timeout(3000)]):AbortSignal.timeout(3000),headers:{Accept:'application/json'}});if(!response.ok)throw Error('SCREEN_BATCH_HTTP_'+response.status);const reader=response.body?.getReader();if(!reader)throw Error('SCREEN_BATCH_BODY_EMPTY');const chunks:Uint8Array[]=[];let bytes=0;try{for(;;){const r=await reader.read();if(r.done)break;bytes+=r.value.length;if(bytes>maxBytes)throw Error('SCREEN_BATCH_SIZE_LIMIT');chunks.push(r.value);}}finally{await reader.cancel().catch(()=>{});}const all=new Uint8Array(bytes);let at=0;for(const chunk of chunks){all.set(chunk,at);at+=chunk.length;}const raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(all));if(Array.isArray(raw)&&raw.length>60000)throw Error('SCREEN_BATCH_ROW_LIMIT');return raw;}
function fetchOfficialJsonForHost(url:string,init:RequestInit){return new URL(url).hostname==='openapi.twse.com.tw'?fetch(url,init):fetchOfficialJson(url,init);}
let releaseTask:{at:number;task:Promise<any>}|undefined;
async function nasMarketDay(date:string){const env=marketReaderEnvironment();if(!env.R2_ACCESS_KEY_ID||!env.R2_SECRET_ACCESS_KEY)throw Error('R2_CREDENTIALS_MISSING');const read=createNasObjectReader({account:'f3daff96c8ef17ca3dc70c3ef051546e',bucket:'stock-lens-private',accessKey:String(env.R2_ACCESS_KEY_ID),secretKey:String(env.R2_SECRET_ACCESS_KEY)}),parse=(b:Uint8Array)=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b));if(!releaseTask||Date.now()-releaseTask.at>60000)releaseTask={at:Date.now(),task:read('nas-v036/latest.json').then(parse)};const catalog=await releaseTask.task;if(catalog.schemaVersion!=='nas-cloud-sync-v1'||catalog.namespace!=='nas-v036'||!Array.isArray(catalog.releases))throw Error('SCREEN_RELEASE_INVALID');const release=catalog.releases.slice(0,40).find((r:any)=>r.targetTradeDate===date);if(!release||! /^[A-Za-z0-9_-]{1,64}$/.test(release.generationId)||release.path!==`nas-v036/manifests/${release.generationId}.json`)throw Error('SCREEN_RELEASE_DAY_UNAVAILABLE');const bytes=await read(release.path);if(await nasHash(bytes)!==release.sha256)throw Error('R2_HASH_MISMATCH');const manifest=parse(bytes),f=manifest.files?.['market_latest.json'];if(manifest.generationId!==release.generationId||manifest.quality?.dailyMarketPublishable!==true||!f||![`generations/${release.generationId}/market_latest.json`,`nas-v036/generations/${release.generationId}/market_latest.json`].includes(f.path))throw Error('SCREEN_RELEASE_FILE_INVALID');const payload=await read(f.path.startsWith('nas-v036/')?f.path:'nas-v036/'+f.path);if(payload.length!==f.bytes||await nasHash(payload)!==f.sha256)throw Error('R2_HASH_MISMATCH');const doc=parse(payload);if(doc.targetTradeDate!==date||doc.stocks?.length!==doc.count)throw Error('SCREEN_RELEASE_DATE_INVALID');return doc.stocks;}
export async function wholeMarketDay(market:MarketDay['market'],date:string){if(!validDate(date)||date>latestCompletedDate())throw Error('SCREEN_DAY_INVALID');return batchMemo('day:'+market+':'+date,async()=>{try{const current=await readNasMarketSnapshot();const rows=current.stocks.filter(r=>r.market===market&&r.tradeDate===date).map(r=>({...r,date:r.tradeDate,shares:r.volume}));if(rows.length)return parseMarketDay(rows,market,date,'R2 market_latest.json');}catch{}try{const rows=await nasMarketDay(date);return parseMarketDay(rows.filter((r:any)=>r.market===market),market,date,'R2 immutable market generation');}catch{}const url=market==='TWSE'?`https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${date.replace(/-/g,'')}&type=ALLBUT0999&response=json`:`https://www.tpex.org.tw/www/zh-tw/afterTrading/otc?date=${date.replace(/-/g,'/')}&type=EW&id=&response=json`;return parseMarketDay(await readBatchJson(url),market,date,url);},d=>d?.market===market&&d.date===date&&d.stocks?.length>0);}
export const screenError=(e:unknown)=>e instanceof Error&&/^[A-Z][A-Z0-9_]+$/.test(e.message)?e.message:'SCREEN_BATCH_UNAVAILABLE';
