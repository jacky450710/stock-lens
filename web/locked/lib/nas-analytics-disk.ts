import type {TodaySnapshot,TodayStock} from './today-dashboard-model';
import type {NasAnomalySnapshot} from './nas-analytics';
export const NAS_DISK_REVISION='nas-analytics-3';
export type DiskAnalytics={revision:string;generationId:string;savedAt:number;snapshot:TodaySnapshot;stocks:TodayStock[];anomalies:NasAnomalySnapshot|null;loaded:number;total:number;warnings:number};
const DB='stock-lens-r2-market-v1',STORE='snapshots';
export function validDiskAnalytics(v:unknown):v is DiskAnalytics{const r=v as DiskAnalytics;return !!r&&r.revision===NAS_DISK_REVISION&&typeof r.generationId==='string'&&r.snapshot?.generationId===r.generationId&&Array.isArray(r.snapshot.quotes)&&r.snapshot.quotes.length>0&&r.snapshot.quotes.length===r.snapshot.quoteCount&&Array.isArray(r.snapshot.sectors)&&Array.isArray(r.stocks)&&r.stocks.length>0&&Number.isInteger(r.loaded)&&r.loaded===r.total&&r.loaded>0&&r.loaded===r.snapshot.shardCount;}
function open(factory:IDBFactory){return new Promise<IDBDatabase>((resolve,reject)=>{const req=factory.open(DB,1);req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE);};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('INDEXEDDB_BLOCKED'));});}
export async function readAnalyticsDisk(factory=globalThis.indexedDB):Promise<DiskAnalytics|null>{if(!factory)return null;let db:IDBDatabase|undefined;try{db=await open(factory);const d=db;return await new Promise(resolve=>{const tx=d.transaction(STORE,'readonly'),req=tx.objectStore(STORE).get('latest');req.onsuccess=()=>resolve(validDiskAnalytics(req.result)?req.result:null);req.onerror=()=>resolve(null);tx.onabort=()=>resolve(null);});}catch{return null;}finally{db?.close();}}
/** One atomic replacement, one generation. Incomplete periods are allowed; interrupted downloads never overwrite. */
export async function writeAnalyticsDisk(record:DiskAnalytics,factory=globalThis.indexedDB){if(!factory||!validDiskAnalytics(record))return false;let db:IDBDatabase|undefined;try{db=await open(factory);const d=db;return await new Promise<boolean>(resolve=>{const tx=d.transaction(STORE,'readwrite');tx.objectStore(STORE).put(record,'latest');tx.oncomplete=()=>resolve(true);tx.onerror=()=>resolve(false);tx.onabort=()=>resolve(false);});}catch{return false;}finally{db?.close();}}
/** Separate bounded public screening record; never touches the121-shard snapshot. */
export async function screenDisk<T>(value?:T,key:`taiex:${string}`|`decision:${string}`|'settled-dashboard'|'screen-latest'|'canonical-tech'|'financials-TWSE'|'financials-TPEx'='screen-latest'):Promise<T|null>{let db:IDBDatabase|undefined;try{const factory=globalThis.indexedDB;if(!factory)return null;db=await open(factory);const d=db;return await new Promise(resolve=>{const tx=d.transaction(STORE,value===undefined?'readonly':'readwrite'),q=value===undefined?tx.objectStore(STORE).get(key):tx.objectStore(STORE).put(value,key);let result:T|null=null;q.onsuccess=()=>{result=value===undefined?q.result??null:value;};tx.oncomplete=()=>resolve(result);tx.onerror=()=>resolve(null);tx.onabort=()=>resolve(null);});}catch{return null;}finally{db?.close();}}

type FinancialDiskSnapshot={generationId:string|null;readAt:number};
/** The pointer and one generation per market share the existing snapshots store. */
export function financialScreenDisk<T extends FinancialDiskSnapshot>(market:'TWSE'|'TPEx'|`stock:${string}`,value?:T){
 return generationDisk<T>('financials-'+market,value);
}
export function dailyHistoryDisk<T extends FinancialDiskSnapshot>(market:string,symbol:string,value?:T){
 return generationDisk<T>('daily-'+market+':'+symbol,value);
}
async function generationDisk<T extends FinancialDiskSnapshot>(scope:string,value?:T):Promise<T|null>{
 const factory=globalThis.indexedDB;
 if(!factory)return null;
 let db:IDBDatabase|undefined;
 try{
  db=await open(factory);
  const connection=db;
  return await new Promise(resolve=>{
   const tx=connection.transaction(STORE,value?'readwrite':'readonly'),store=tx.objectStore(STORE),pointer=scope+'-generation';
   let data:T|null=null;
   const current=store.get(pointer);
   current.onsuccess=()=>{
    const old=typeof current.result==='string'?current.result:null;
    if(value){
     const key=scope+':'+(value.generationId??'fallback');
     store.put(value,key);
     store.put(key,pointer);
     if(old&&old!==key)store.delete(old);
    }else if(old){
     const record=store.get(old);
     record.onsuccess=()=>{data=record.result??null;};
    }
   };
   tx.oncomplete=()=>resolve(data);
   tx.onerror=tx.onabort=()=>resolve(null);
  });
 }catch{return null;}finally{db?.close();}
}

// One bounded slot per market/symbol. Batch reads share a single transaction;
// only computed public measures enter this store, never account or API envelopes.
export async function readScoreBatch<T>(keys:string[]):Promise<Map<string,T>>{
 const values=new Map<string,T>();
 if(!keys.length)return values;
 let db:IDBDatabase|undefined;
 try{
  if(!globalThis.indexedDB)return values;
  db=await open(globalThis.indexedDB);
  const tx=db.transaction(STORE,'readonly'),store=tx.objectStore(STORE);
  await new Promise<void>(resolve=>{
   tx.oncomplete=tx.onabort=()=>resolve();
   for(const key of keys){
    const record=store.get('decision:'+key);
    record.onsuccess=()=>{if(record.result)values.set(key,record.result);};
   }
  });
 }catch{/* A blocked database falls back to the existing calculation queue. */}
 finally{db?.close();}
 return values;
}
