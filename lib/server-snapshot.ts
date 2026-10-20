import {sourceReadonlyDatabase} from './source-readonly-database';
import {env} from 'cloudflare:workers';
import {assertPublication,guardedSnapshot} from './publication-gate';
import {assertSnapshotIntegrity} from './data-integrity';

type StoredSnapshot={payload:string;data_date:string|null;updated_at:number};
type StoredChunk={payload:string};
// At most 48 KB UTF-8 per parameter, including non-ASCII Chinese text.
const chunkSize=16_000;
function db(){return sourceReadonlyDatabase((env as any).DB) as D1Database|undefined}
export async function snapshotKeys(prefix:string,limit=2000):Promise<string[]>{
 const binding=db();if(!binding)return [];
 const result=await binding.prepare('SELECT key FROM data_snapshots WHERE key >= ? AND key < ? ORDER BY key LIMIT ?').bind(prefix,prefix+'\uffff',limit).all<{key:string}>();
 return (result.results||[]).map((row:{key:string})=>row.key);
}
async function readStoredSnapshot<T>(key:string):Promise<{data:T;dataDate:string|null;updatedAt:number;generation:string}|null>{
 try{
  const binding=db();if(!binding)return null;
  const row=await binding.prepare('SELECT payload,data_date,updated_at FROM data_snapshots WHERE key=?').bind(key).first<StoredSnapshot>();
  if(!row?.payload)return null;
  let payload=row.payload;
  if(payload.startsWith('@chunks:')){
   const parts=payload.split(':'),chunkKey=parts.length===2?key:parts.slice(1,-1).join(':'),expected=Number(parts.at(-1));
   const result=await binding.prepare('SELECT payload FROM data_snapshot_chunks WHERE key=? ORDER BY chunk_index').bind(chunkKey).all<StoredChunk>();
   if(result.results?.length!==expected)throw Error('SNAPSHOT_CHUNK_COUNT_MISMATCH');
   payload=(result.results||[]).map((x:StoredChunk)=>x.payload).join('');
  }
  return {data:JSON.parse(payload) as T,dataDate:row.data_date,updatedAt:Number(row.updated_at)||0,generation:row.payload};
 }catch(e){console.error('Snapshot read failed',key,e instanceof Error?e.message:String(e));return null}
}
// Coalesce identical D1 reads. Cache only small records for one second so a
// history response cannot retain tens of MB or hide a new published generation.
const reads=new Map<string,Promise<any>>(),memo=new Map<string,{at:number,value:any}>();
export async function readSnapshot<T>(key:string,fresh=false):Promise<{data:T;dataDate:string|null;updatedAt:number;generation:string}|null>{
 if(!fresh){const hit=memo.get(key);if(hit&&Date.now()-hit.at<1000)return hit.value;if(reads.has(key))return reads.get(key)!;}
 const task=readStoredSnapshot<T>(key).then(value=>{if(!fresh&&value&&!value.generation.startsWith('@chunks:')&&value.generation.length<12000){if(memo.size>=64)memo.delete(memo.keys().next().value!);memo.set(key,{at:Date.now(),value});}return value;}).finally(()=>{if(reads.get(key)===task)reads.delete(key)});
 if(!fresh)reads.set(key,task);return task;
}
export async function writeSnapshot(key:string,data:unknown,dataDate:string|null){
 const binding=db();if(!binding)throw Error('SNAPSHOT_DB_UNAVAILABLE');
 const health=()=>{if(/^stock:\d{4,6}$/.test(key))return {kind:'rawPrice',scope:key.slice(6)};if(/^(market-heatmap:|market-flow:|official-price-day:)/.test(key))return {kind:'rawPrice',scope:'market'};if(key.startsWith('institutional-'))return {kind:'institutional',scope:(data as any)?.symbol||(/:stock:\d{4,6}$/.test(key)?key.split(':').at(-1):'market')};if(key.startsWith('revenue:mops:'))return {kind:'revenue',scope:'market'};return null;};
  const validate=async(previous:any)=>{try{assertSnapshotIntegrity(key,data,dataDate,previous);assertPublication(key,data,dataDate,previous);}catch(e){if(guardedSnapshot(key)){const failure={snapshotKey:key,reason:e instanceof Error?e.message:'VALIDATION_FAILED',occurredAt:Date.now(),dataDate};await writeSnapshot('publication-failure:'+key,failure,null);const h=health();if(h)await writeSnapshot(`validation-failure:${h.kind}:${h.scope}`,failure,null);}throw e;}};
  await validate(await readSnapshot(key,true));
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
  const priceKey=guardedSnapshot(key);
  let activated=false;
  for(let attempt=0;attempt<3&&!activated;attempt++){
   const current=priceKey?await readSnapshot(key,true):null;
   if(priceKey)await validate(current);
   const result=await binding.prepare('INSERT INTO data_snapshots (key,payload,data_date,updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,data_date=excluded.data_date,updated_at=excluded.updated_at WHERE excluded.updated_at >= data_snapshots.updated_at'+(priceKey?' AND data_snapshots.payload=? AND (data_snapshots.data_date IS NULL OR excluded.data_date>=data_snapshots.data_date)':'')).bind(key,`@chunks:${chunkKey}:${chunks.length}`,dataDate,Math.max(Date.now(),Number(current?.updatedAt||0)+1),...(priceKey?[current?.generation||'']:[])).run();
   activated=result.meta?.changes!==0;
  }
  if(!activated)throw Error('SNAPSHOT_CONCURRENT_UPDATE_REJECTED');
  memo.delete(key);reads.delete(key);
 }catch(e){console.error('Snapshot write failed',key,e instanceof Error?e.message:String(e));throw e}
 // D1 rejects long LIKE patterns. Indexed bounds also avoid matching wildcard characters in keys.
 // Retain recent generations so an in-flight reader of the previous pointer can finish.
 try{await binding.prepare('DELETE FROM data_snapshot_chunks WHERE key >= ? AND key < ? AND key != ?').bind(`${key}:`,`${key}:${updatedAt-300_000}`,chunkKey).run()}
 catch(e){console.error('Snapshot cleanup deferred',key,e instanceof Error?e.message:String(e))}
 const h=health();if(h){const healthKey=`validation-failure:${h.kind}:${h.scope}`,failed=await readSnapshot<any>(healthKey);if(failed?.data?.snapshotKey===key&&!failed.data.resolvedAt)await writeSnapshot(healthKey,{...failed.data,resolvedAt:updatedAt},null);}
  if(guardedSnapshot(key)){const failed=await readSnapshot<any>('publication-failure:'+key);if(failed?.data&&!failed.data.resolvedAt)await writeSnapshot('publication-failure:'+key,{...failed.data,resolvedAt:updatedAt},null);}
  return {writtenChunks:chunks.length,generatedAt:new Date(updatedAt).toISOString()};
}
