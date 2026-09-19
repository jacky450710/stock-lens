import {env} from 'cloudflare:workers';

type StoredSnapshot={payload:string;data_date:string|null;updated_at:number};
type StoredChunk={payload:string};
const chunkSize=60_000;

function db(){return (env as any).DB as D1Database|undefined}

export async function snapshotKeys(prefix:string,limit=2000):Promise<string[]>{
 const binding=db();if(!binding)return [];
 const result=await binding.prepare('SELECT key FROM data_snapshots WHERE key >= ? AND key < ? ORDER BY key LIMIT ?').bind(prefix,prefix+'\uffff',limit).all<{key:string}>();
 return (result.results||[]).map((row:{key:string})=>row.key);
}

export async function readSnapshot<T>(key:string):Promise<{data:T;dataDate:string|null;updatedAt:number}|null>{
 try{const binding=db();if(!binding)return null;const row=await binding.prepare('SELECT payload,data_date,updated_at FROM data_snapshots WHERE key=?').bind(key).first<StoredSnapshot>();if(!row?.payload)return null;let payload=row.payload;if(payload.startsWith('@chunks:')){const parts=payload.split(':'),chunkKey=parts.length===2?key:parts.slice(1,-1).join(':'),result=await binding.prepare('SELECT payload FROM data_snapshot_chunks WHERE key=? ORDER BY chunk_index').bind(chunkKey).all<StoredChunk>();payload=(result.results||[]).map(x=>x.payload).join('');if(!payload)return null}return{data:JSON.parse(payload) as T,dataDate:row.data_date,updatedAt:Number(row.updated_at)||0}}
 catch(e){console.error('Snapshot read failed',key,e);return null}
}

export async function writeSnapshot(key:string,data:unknown,dataDate:string|null){
 try{const binding=db();if(!binding)return;const payload=JSON.stringify(data),chunks=Array.from({length:Math.ceil(payload.length/chunkSize)},(_,i)=>payload.slice(i*chunkSize,(i+1)*chunkSize)),updatedAt=Date.now(),chunkKey=`${key}:${updatedAt}`;for(let i=0;i<chunks.length;i+=20)await binding.batch(chunks.slice(i,i+20).map((chunk,j)=>binding.prepare('INSERT INTO data_snapshot_chunks (key,chunk_index,payload) VALUES (?,?,?)').bind(chunkKey,i+j,chunk)));await binding.prepare('INSERT INTO data_snapshots (key,payload,data_date,updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,data_date=excluded.data_date,updated_at=excluded.updated_at').bind(key,`@chunks:${chunkKey}:${chunks.length}`,dataDate,updatedAt).run();await binding.prepare('DELETE FROM data_snapshot_chunks WHERE key LIKE ? AND key != ?').bind(`${key}:%`,chunkKey).run()}
 catch(e){console.error('Snapshot write failed',key,e instanceof Error?e.message:String(e),e instanceof Error&&e.cause instanceof Error?e.cause.message:'')}
}
