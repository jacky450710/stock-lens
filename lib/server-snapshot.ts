import {env} from 'cloudflare:workers';

type StoredSnapshot={payload:string;data_date:string|null;updated_at:number};
type StoredChunk={payload:string};
// At most 48 KB UTF-8 per parameter, including non-ASCII Chinese text.
const chunkSize=16_000;
function db(){return (env as any).DB as D1Database|undefined}
/** Inspect the active snapshot pointer without loading or parsing its chunked payload. */
export async function readSnapshotDate(key:string):Promise<string|null>{
 const binding=db();if(!binding)return null;
 const row=await binding.prepare('SELECT data_date FROM data_snapshots WHERE key=?').bind(key).first<{data_date:string|null}>();
 return row?.data_date??null;
}
export async function snapshotKeys(prefix:string,limit=2000):Promise<string[]>{
 const binding=db();if(!binding)return [];
 const result=await binding.prepare('SELECT key FROM data_snapshots WHERE key >= ? AND key < ? ORDER BY key LIMIT ?').bind(prefix,prefix+'\uffff',limit).all<{key:string}>();
 return (result.results||[]).map((row:{key:string})=>row.key);
}
export async function readSnapshot<T>(key:string):Promise<{data:T;dataDate:string|null;updatedAt:number;chunkCount:number}|null>{
 try{
  const binding=db();if(!binding)return null;
  const row=await binding.prepare('SELECT payload,data_date,updated_at FROM data_snapshots WHERE key=?').bind(key).first<StoredSnapshot>();
  if(!row?.payload)return null;
  let payload=row.payload;
  let chunkCount=0;
  if(payload.startsWith('@chunks:')){
   const parts=payload.split(':'),chunkKey=parts.length===2?key:parts.slice(1,-1).join(':'),expected=Number(parts.at(-1));
   const result=await binding.prepare('SELECT payload FROM data_snapshot_chunks WHERE key=? ORDER BY chunk_index').bind(chunkKey).all<StoredChunk>();
   if(result.results?.length!==expected)throw Error('SNAPSHOT_CHUNK_COUNT_MISMATCH');
   chunkCount=expected;
   payload=(result.results||[]).map((x:StoredChunk)=>x.payload).join('');
  }
  return {data:JSON.parse(payload) as T,dataDate:row.data_date,updatedAt:Number(row.updated_at)||0,chunkCount};
 }catch(e){console.error('Snapshot read failed',key,e instanceof Error?e.message:String(e));return null}
}
export async function writeSnapshot(key:string,data:unknown,dataDate:string|null){
 const binding=db();if(!binding)throw Error('SNAPSHOT_DB_UNAVAILABLE');
 const payload=JSON.stringify(data);
 if(typeof payload!=='string')throw Error('SNAPSHOT_SERIALIZATION_FAILED');
 const chunks:string[]=[];
 for(let start=0;start<payload.length;){let end=Math.min(start+chunkSize,payload.length);const c=payload.charCodeAt(end-1);if(end<payload.length&&c>=0xD800&&c<=0xDBFF)end--;chunks.push(payload.slice(start,end));start=end;}
 const updatedAt=Date.now(),chunkKey=`${key}:${updatedAt}:${crypto.randomUUID()}`;
 try{
  for(let i=0;i<chunks.length;i+=8)await binding.batch(chunks.slice(i,i+8).map((chunk,j)=>binding.prepare('INSERT INTO data_snapshot_chunks (key,chunk_index,payload) VALUES (?,?,?)').bind(chunkKey,i+j,chunk)));
  const verified=await binding.prepare('SELECT COUNT(*) AS count FROM data_snapshot_chunks WHERE key=?').bind(chunkKey).first<{count:number}>();
  if(Number(verified?.count)!==chunks.length)throw Error('SNAPSHOT_WRITE_COUNT_MISMATCH');
  // Only a fully staged, verified generation becomes active. Failed writes keep the old pointer.
  await binding.prepare('INSERT INTO data_snapshots (key,payload,data_date,updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,data_date=excluded.data_date,updated_at=excluded.updated_at WHERE excluded.updated_at >= data_snapshots.updated_at').bind(key,`@chunks:${chunkKey}:${chunks.length}`,dataDate,updatedAt).run();
 }catch(e){console.error('Snapshot write failed',key,e instanceof Error?e.message:String(e));throw e}
 // D1 rejects long LIKE patterns. Indexed bounds also avoid matching wildcard characters in keys.
 // Retain recent generations so an in-flight reader of the previous pointer can finish.
 try{await binding.prepare('DELETE FROM data_snapshot_chunks WHERE key >= ? AND key < ? AND key != ?').bind(`${key}:`,`${key}:${updatedAt-300_000}`,chunkKey).run()}
 catch(e){console.error('Snapshot cleanup deferred',key,e instanceof Error?e.message:String(e))}
 return {writtenChunks:chunks.length,generatedAt:new Date(updatedAt).toISOString()};
}

export type SnapshotWrite = {key:string;data:unknown;dataDate:string|null};
const ingestionLockKey='market-ingestion:v2:lease';
/** Cross-isolate lease in the existing D1 store. Only its owner can publish. */
export async function acquireMarketLease(owner:string,now=Date.now()){
 const binding=db();if(!binding)throw Error('SNAPSHOT_DB_UNAVAILABLE');
 const result=await binding.prepare('INSERT INTO data_snapshots (key,payload,data_date,updated_at) VALUES (?,?,NULL,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at WHERE data_snapshots.updated_at < ?')
 .bind(ingestionLockKey,JSON.stringify({owner}),now+180_000,now).run();
 return Number(result.meta?.changes)===1;
}
export async function releaseMarketLease(owner:string){
 const binding=db();if(!binding)return;
 await binding.prepare('DELETE FROM data_snapshots WHERE key=? AND payload=?').bind(ingestionLockKey,JSON.stringify({owner})).run();
}
/** Stage all chunks first; switch every active snapshot pointer in ONE D1 transaction. */
export async function writeMarketSnapshotBatch(entries:SnapshotWrite[],owner:string,targetDate:string){
 const binding=db();if(!binding)throw Error('SNAPSHOT_DB_UNAVAILABLE');
 if(new Set(entries.map(e=>e.key)).size!==entries.length)throw Error('DUPLICATE_SNAPSHOT_KEY');
 const pointers:{key:string;payload:string;date:string|null}[]=[];
 for(const entry of entries){
  const payload=JSON.stringify(entry.data);if(typeof payload!=='string')throw Error('SNAPSHOT_SERIALIZATION_FAILED');
  const chunks:string[]=[];
  for(let start=0;start<payload.length;){let end=Math.min(start+chunkSize,payload.length);const c=payload.charCodeAt(end-1);if(end<payload.length&&c>=0xD800&&c<=0xDBFF)end--;chunks.push(payload.slice(start,end));start=end;}
  const generation=`${entry.key}:${Date.now()}:${crypto.randomUUID()}`;
  for(let i=0;i<chunks.length;i+=8)await binding.batch(chunks.slice(i,i+8).map((chunk,j)=>binding.prepare('INSERT INTO data_snapshot_chunks (key,chunk_index,payload) VALUES (?,?,?)').bind(generation,i+j,chunk)));
  const verified=await binding.prepare('SELECT COUNT(*) AS count FROM data_snapshot_chunks WHERE key=?').bind(generation).first<{count:number}>();
  if(Number(verified?.count)!==chunks.length)throw Error('SNAPSHOT_WRITE_COUNT_MISMATCH');
  pointers.push({key:entry.key,payload:`@chunks:${generation}:${chunks.length}`,date:entry.dataDate});
 }
 const now=Date.now(),lease=JSON.stringify({owner});
 // D1 batch executes transactionally. The same lease/date condition gates EVERY pointer.
 const result=await binding.batch(pointers.map(p=>binding.prepare(`INSERT INTO data_snapshots (key,payload,data_date,updated_at)
 SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM data_snapshots WHERE key=? AND payload=? AND updated_at>?)
 AND NOT EXISTS (SELECT 1 FROM data_snapshots WHERE key='market:latest-canonical:v2' AND data_date>?)
 ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,data_date=excluded.data_date,updated_at=excluded.updated_at`)
 .bind(p.key,p.payload,p.date,now,ingestionLockKey,lease,now,targetDate)));
 if(result.some(r=>Number(r.meta?.changes)!==1))throw Error('PROMOTION_LEASE_LOST_OR_NEWER_DATE');
 return {promoted:true,count:entries.length};
}
