import {readApiJson} from './client-api-error';
import {assertIntradayPublication,aggregatePublished15To60,completedHourBars} from './intraday-candles';
const memory=new Map<string,any>(),pending=new Map<string,{task:Promise<any>;signal?:AbortSignal}>(),DB='stock-lens-intraday-v1';
let minutesVersion='legacy';
export function setIntradayCacheVersion(version:string){minutesVersion=version||'legacy';}
export async function clearIntradayCache(){memory.clear();minutesVersion='legacy';await disk('__clear__',undefined,true);}
export function minuteScreenCache<T>(version:string,value?:T):Promise<T|null>{return disk('r2-screen:'+version,value);}
function openDisk(){
 return new Promise<IDBDatabase>((resolve,reject)=>{
  const q=indexedDB.open(DB,1);
  q.onupgradeneeded=()=>q.result.createObjectStore('bars');
  q.onsuccess=()=>resolve(q.result);
  q.onerror=()=>reject(q.error);
  q.onblocked=()=>reject(Error('INDEXEDDB_BLOCKED'));
 });
}
async function disk(key:string,value?:any,clear=false){if(typeof indexedDB==='undefined')return null;let db:IDBDatabase|undefined;try{db=await openDisk();const database=db;return await new Promise<any>(resolve=>{const tx=database.transaction('bars',value||clear?'readwrite':'readonly'),store=tx.objectStore('bars'),q=clear?store.clear():value?store.put(value,key):store.get(key);let result:any=null;q.onsuccess=()=>{result=value||q.result||null;};if(value){const keys=store.getAllKeys();keys.onsuccess=()=>{for(const k of keys.result.filter(k=>k!==key).slice(0,Math.max(0,keys.result.length-64)))store.delete(k);};}tx.oncomplete=()=>resolve(result);tx.onerror=()=>resolve(null);tx.onabort=()=>resolve(null);});}catch{return null;}finally{db?.close();}}
export async function rememberIntraday(value:any){
 assertIntradayPublication(value);
 if(value.minutesVersion)setIntradayCacheVersion(value.minutesVersion);
 const key=value.symbol+':'+value.intervalMinutes+':'+minutesVersion,entry={at:Date.now(),value};
 if(value.intervalMinutes===60){
  const retained=await cachedIntraday(value.symbol,60);
  if(retained&&(retained.dataDate>value.dataDate||
   retained.dataDate===value.dataDate&&completedHourBars(retained).length>completedHourBars(value).length))return;
 }
 memory.set(key,entry);
 while(memory.size>64)memory.delete(memory.keys().next().value!);
 await disk(key,entry);
 if(value.intervalMinutes===15)try{await rememberIntraday(aggregatePublished15To60(value));}catch{}
}
export async function cachedIntraday(symbol:string,interval:5|15|60){const key=symbol+':'+interval+':'+minutesVersion,entry=memory.get(key)||await disk(key);try{assertIntradayPublication(entry?.value);if(entry.value.symbol!==symbol||entry.value.intervalMinutes!==interval)return null;memory.set(key,entry);return {...entry.value,clientCacheAt:entry.at,cacheOrigin:'indexeddb'};}catch{return null;}}
/** A local batch read for the ranking. It never enters the intraday fetch queue. */
export async function cachedIntradayForDay(date:string){
 const finest=new Map<string,{interval:number;prices:number[]}>();
 const accept=(value:any)=>{
  if(value?.dataDate!==date)return;
  try{assertIntradayPublication(value);}catch{return;}
  const market=value.market==='上櫃'?'TPEx':'TWSE',key=market+':'+value.symbol;
  const prices=(value.bars as {tradeDate:string;close:number;provisional:boolean}[])
   .filter(bar=>bar.tradeDate===date&&!bar.provisional).map(bar=>bar.close);
  const previous=finest.get(key);
  if(prices.length>1&&(!previous||value.intervalMinutes<previous.interval||
     value.intervalMinutes===previous.interval&&prices.length>previous.prices.length)){
   finest.set(key,{interval:value.intervalMinutes,prices});
  }
 };
 for(const entry of memory.values())accept(entry.value);
 if(typeof indexedDB!=='undefined'){
  let db:IDBDatabase|undefined;
  try{
   db=await openDisk();
   const records=await new Promise<{value:any}[]>((resolve,reject)=>{
    const read=db!.transaction('bars','readonly').objectStore('bars').getAll(undefined,64);
    read.onsuccess=()=>resolve(read.result);
    read.onerror=()=>reject(read.error);
   });
   for(const record of records)accept(record?.value);
  }catch{}finally{db?.close();}
 }
 return new Map([...finest].map(([key,entry])=>[key,entry.prices]));
}

export function requestIntraday(symbol:string,interval:5|15|60,force=false,onCached?:(value:any)=>void,signal?:AbortSignal,publishedOnly=false,resonance=false,minimumDate?:string){
 const key=symbol+':'+interval+':'+minutesVersion+':'+(resonance?'resonance:':'')+(force?'refresh':publishedOnly?'published':'default')+(minimumDate?':'+minimumDate:'');
 const active=pending.get(key);if(active&&!active.signal?.aborted)return active.task;
 const task=(async()=>{
  let old=await cachedIntraday(symbol,interval);
  if(interval===60&&!completedHourBars(old).length){
   const fine=await cachedIntraday(symbol,15);
   if(fine)try{old={...aggregatePublished15To60(fine),clientCacheAt:fine.clientCacheAt};}catch{}
  }
  if(old)onCached?.(old);
  if(!force&&old&&(!minimumDate||old.dataDate>=minimumDate)&&Date.now()-old.clientCacheAt<300000&&(!resonance||completedHourBars(old).length>=60))return old;
  const controller=new AbortController(),abort=()=>controller.abort(),timer=setTimeout(abort,30_000);
  if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
  try{
   const r=await fetch('/api/intraday?id='+encodeURIComponent(symbol)+'&timeframe='+interval+(resonance?'&resonance=1':'')+(force?'&refresh=1':publishedOnly?'&published=1':''),{cache:'no-store',signal:controller.signal});
   const value=await readApiJson(r);
   assertIntradayPublication(value);
   if(value.symbol!==symbol||value.intervalMinutes!==interval)throw Error('INTRADAY_IDENTITY_MISMATCH');
   if(resonance&&old&&old.dataDate>=value.dataDate&&completedHourBars(old).length>completedHourBars(value).length)return old;
   if(!value.refreshFailed)await rememberIntraday(value);
   return value;
  }catch(e){
   if(old)return {...old,stale:true,refreshFailed:true,errorCode:(e as any).errorCode||(e as Error).message};
   if(interval===60){const fine=await cachedIntraday(symbol,15);if(fine)return aggregatePublished15To60(fine);}
   throw e;
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
 })().finally(()=>{if(pending.get(key)?.task===task)pending.delete(key);});
 pending.set(key,{task,signal});return task;
}
