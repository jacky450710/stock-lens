import {env} from 'cloudflare:workers';
import {readSnapshot} from './server-snapshot';
import {assertSnapshotIntegrity} from './data-integrity';
import {assertPublication,guardedSnapshot} from './publication-gate';

// A batch is a single invocation, not a loop over every batch in the dataset.
export const WRITER_CONFIG={release:'premium-writer-v25-1',batchSize:25,maxBatchSize:50,maxCandidateBytes:1_500_000,maxRows:3000,maxBatchBytes:64_000,concurrency:1};
const db=()=>{const d=(env as any).DB as D1Database;if(!d)throw Error('WRITER_DB_UNAVAILABLE');return d;};
export async function checksum(text:string){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))).map(n=>n.toString(16).padStart(2,'0')).join('');}
export async function boundedText(response:Response,maxBytes:number){
 const length=Number(response.headers.get('content-length'));if(length>maxBytes)throw Error('SOURCE_BODY_TOO_LARGE');
 const reader=response.body?.getReader();if(!reader)return '';const decoder=new TextDecoder();let size=0,text='';
 try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBytes){await reader.cancel();throw Error('SOURCE_BODY_TOO_LARGE');}text+=decoder.decode(value,{stream:true});}return text+decoder.decode();}finally{reader.releaseLock();}
}
export type RowWrite={key:string;date:string|null;inputKey:string;generation:string;header:any;rowField:string;totalItems:number;processedItems:number;cursor:number;batchSize:number;stage:'validate'|'write'|'publish'|'complete';batchId:string;chain:string;pending?:{text:string;digest:string;count:number;index:number};metrics?:any};
export function validatedBatchSize(n:number){if(!Number.isInteger(n)||n<1||n>WRITER_CONFIG.maxBatchSize)throw Error('WRITER_BATCH_SIZE_INVALID');return n;}
export async function beginRowWrite(key:string,data:any,date:string|null,jobId:string,batchSize=WRITER_CONFIG.batchSize):Promise<RowWrite>{
 validatedBatchSize(batchSize);if(!guardedSnapshot(key))throw Error('WRITER_KEY_NOT_GUARDED');
 const rowField=Array.isArray(data.rows)?'rows':Array.isArray(data.stocks)?'stocks':null;
 if(!rowField||!data[rowField].length||data[rowField].length>WRITER_CONFIG.maxRows)throw Error('WRITER_ROW_COUNT_INVALID');
 if((key.startsWith('official-price-day:')||key.startsWith('institutional-history:market:'))&&(data.tradeDate!==date||key.split(':').at(-1)!==date||data[rowField].some((r:any)=>(r.tradeDate||r.date)!==date)))throw Error('WRITER_DATASET_DATE_MISMATCH');
 const text=JSON.stringify(data),bytes=new TextEncoder().encode(text).byteLength;if(bytes>WRITER_CONFIG.maxCandidateBytes)throw Error('WRITER_CANDIDATE_TOO_LARGE');
 const identities=new Set();for(const r of data[rowField]){const identity=(r.symbol||r.id)+':'+(r.tradeDate||r.date||date);if(identities.has(identity))throw Error('WRITER_DUPLICATE_ROW');identities.add(identity);}
 // Durable, untrusted input spool. It is never a public snapshot or export key.
 // Fetch is bounded by a byte/row cap; no indicator computation or row upserts run here.
 const inputKey='premium-input:'+jobId+':'+crypto.randomUUID(),encoded=new TextEncoder().encode(text),parts:string[]=[];
 for(let start=0;start<encoded.length;){let end=Math.min(start+64000,encoded.length);while(end<encoded.length&&encoded[end]>=128&&encoded[end]<192)end--;parts.push(new TextDecoder('utf-8',{fatal:true}).decode(encoded.slice(start,end)));start=end;}
 if(parts.length>24)throw Error('WRITER_SPOOL_SQL_BUDGET');
 const d=db();for(let i=0;i<parts.length;i+=4)await d.batch(parts.slice(i,i+4).map((part,j)=>d.prepare('INSERT INTO data_snapshot_chunks (key,chunk_index,payload) VALUES (?,?,?)').bind(inputKey,i+j,part)));
 const saved=await d.prepare('SELECT chunk_index,payload FROM data_snapshot_chunks WHERE key=? ORDER BY chunk_index').bind(inputKey).all<any>();
 if(saved.results?.length!==parts.length||await checksum(saved.results.map((r:any)=>r.payload).join(''))!==await checksum(text))throw Error('WRITER_SPOOL_READBACK');
 await d.prepare('INSERT INTO data_snapshots (key,payload,data_date,updated_at) VALUES (?,?,NULL,?)').bind(inputKey,'@chunks:'+inputKey+':'+parts.length,Date.now()).run();
 const header={...data};delete header[rowField];if(new TextEncoder().encode(JSON.stringify(header)).byteLength>16000)throw Error('WRITER_METADATA_TOO_LARGE');
 return {key,date,inputKey,generation:key+':'+Date.now()+':'+crypto.randomUUID(),header,rowField,totalItems:data[rowField].length,processedItems:0,cursor:0,batchSize,stage:'validate',batchId:jobId+':'+(date||'undated')+':0',chain:'',metrics:{inputBytes:bytes}};
}
export async function stepRowWrite(job:RowWrite,normalize?:(rows:any[])=>Promise<any[]>,assertLease?:()=>Promise<void>):Promise<RowWrite>{
 const start=performance.now(),d=db();validatedBatchSize(job.batchSize);
 if(job.stage==='complete')return job;
 if(job.stage==='validate'){
  const input=(await readSnapshot<any>(job.inputKey,true))?.data;if(!input)throw Error('WRITER_INPUT_MISSING');
  const source=input[job.rowField].slice(job.cursor,job.cursor+job.batchSize),rows=normalize?await normalize(source):source;
  if(rows.length!==source.length)throw Error('WRITER_NORMALIZATION_DROPPED_ROWS');
  if(job.key.startsWith('institutional-history:')&&rows.some((r:any)=>![r.foreign,r.trust,r.dealer,r.total].every(Number.isFinite)))throw Error('WRITER_INSTITUTIONAL_PARTIAL');
  if(job.header.quarantine?.length)throw Error('WRITER_SOURCE_QUARANTINE');
  if(job.key.startsWith('official-price-day:'))job={...job,header:{...job.header,completeness:job.header.completeness==='partial'||rows.some((r:any)=>!r.previousTradeDate||!(r.previousClose>0))?'partial':'complete'}};
  const candidate={...job.header,[job.rowField]:rows};assertSnapshotIntegrity(job.key,candidate,job.date,null);assertPublication(job.key,candidate,job.date,null);
  const text=JSON.stringify(rows).slice(1,-1),bytes=new TextEncoder().encode(text).byteLength;if(bytes>WRITER_CONFIG.maxBatchBytes)throw Error('WRITER_BATCH_TOO_LARGE');
  if(new TextEncoder().encode(JSON.stringify({header:job.header,text})).byteLength>96000)throw Error('WRITER_CHECKPOINT_TOO_LARGE');
  return {...job,stage:'write',pending:{text,digest:await checksum(text),count:rows.length,index:Math.floor(job.cursor/job.batchSize)},metrics:{...job.metrics,validationMs:performance.now()-start,requestItems:rows.length,bytes,sqlStatements:0}};
 }
 if(job.stage==='write'){
  await assertLease?.();
  const p=job.pending;if(!p||await checksum(p.text)!==p.digest)throw Error('WRITER_PENDING_CHECKSUM');
  const payload=(p.index?',':'')+p.text,index=p.index+1;
  const old=await d.prepare('SELECT payload FROM data_snapshot_chunks WHERE key=? AND chunk_index=?').bind(job.generation,index).first<any>();
  if(old&&old.payload!==payload)throw Error('WRITER_BATCH_CONFLICT');
  if(!old)await d.prepare('INSERT INTO data_snapshot_chunks (key,chunk_index,payload) VALUES (?,?,?) ON CONFLICT(key,chunk_index) DO NOTHING').bind(job.generation,index,payload).run();
  const saved=await d.prepare('SELECT payload FROM data_snapshot_chunks WHERE key=? AND chunk_index=?').bind(job.generation,index).first<any>();
  if(!saved||await checksum(saved.payload)!==await checksum(payload))throw Error('WRITER_READBACK_FAILED');
  const cursor=job.cursor+p.count;
  return {...job,pending:undefined,cursor,processedItems:cursor,stage:cursor===job.totalItems?'publish':'validate',batchId:job.batchId.replace(/:\d+$/,':'+cursor),chain:await checksum(job.chain+':'+p.digest),metrics:{...job.metrics,writeMs:performance.now()-start,sqlStatements:old?2:3,skipped:!!old}};
 }
 // Final gate runs once, after every individually verified batch. The active
 // pointer remains unchanged until the entire generation passes both gates.
 const count=Math.ceil(job.totalItems/job.batchSize),header=JSON.stringify(job.header),prefix=header.slice(0,-1)+(header==='{}'?'':',')+JSON.stringify(job.rowField)+':[';
 await d.batch([d.prepare('INSERT INTO data_snapshot_chunks (key,chunk_index,payload) VALUES (?,?,?) ON CONFLICT(key,chunk_index) DO UPDATE SET payload=excluded.payload').bind(job.generation,0,prefix),d.prepare('INSERT INTO data_snapshot_chunks (key,chunk_index,payload) VALUES (?,?,?) ON CONFLICT(key,chunk_index) DO UPDATE SET payload=excluded.payload').bind(job.generation,count+1,']}')]);
 const parts=await d.prepare('SELECT chunk_index,payload FROM data_snapshot_chunks WHERE key=? ORDER BY chunk_index').bind(job.generation).all<any>();
 if(parts.results?.length!==count+2||parts.results.some((r:any,i:number)=>r.chunk_index!==i))throw Error('WRITER_GENERATION_INCOMPLETE');
 const text=parts.results.map((r:any)=>r.payload).join(''),candidate=JSON.parse(text);if(candidate[job.rowField].length!==job.totalItems)throw Error('WRITER_COUNT_MISMATCH');
 let chain='';for(const r of parts.results.slice(1,-1)){const body=r.chunk_index===1?r.payload:r.payload.slice(1);chain=await checksum(chain+':'+await checksum(body));}if(chain!==job.chain)throw Error('WRITER_CHAIN_MISMATCH');
 const previous=await readSnapshot<any>(job.key,true);assertSnapshotIntegrity(job.key,candidate,job.date,previous);assertPublication(job.key,candidate,job.date,previous);
 const pointer='@chunks:'+job.generation+':'+(count+2);
 await assertLease?.();
 const result=await d.prepare('INSERT INTO data_snapshots (key,payload,data_date,updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,data_date=excluded.data_date,updated_at=excluded.updated_at WHERE data_snapshots.payload=? AND (data_snapshots.data_date IS NULL OR excluded.data_date>=data_snapshots.data_date)').bind(job.key,pointer,job.date,Math.max(Date.now(),(previous?.updatedAt||0)+1),previous?.generation||'').run();
 if(result.meta.changes===0){const active=await readSnapshot<any>(job.key,true);if(active?.generation!==pointer)throw Error('WRITER_PUBLICATION_CONFLICT');}
 const active=await readSnapshot<any>(job.key,true);if(active?.generation!==pointer||active.data[job.rowField].length!==job.totalItems)throw Error('WRITER_PUBLICATION_READBACK');
 return {...job,stage:'complete',metrics:{...job.metrics,publishMs:performance.now()-start,totalBytes:new TextEncoder().encode(text).byteLength,checksum:await checksum(text)}};
}

export function resourceExceeded(error:unknown){return /\b1102\b|exceeded resource|exceeded.*(?:cpu|memory)|RESOURCE_EXCEEDED/i.test(String(error));}
export function retryableSourceError(error:unknown){return !resourceExceeded(error)&&/timeout|timed out|abort|HTTP_(?:429|5\d\d)|network|ECONN/.test(String(error));}
export async function publishCopiedGeneration(key:string,date:string|null,generation:string,count:number){
 if(!guardedSnapshot(key)||!Number.isInteger(count)||count<1||count>96)throw Error('COPY_MANIFEST_INVALID');
 const d=db(),parts=await d.prepare('SELECT chunk_index,payload FROM data_snapshot_chunks WHERE key=? ORDER BY chunk_index').bind(generation).all<any>();
 if(parts.results?.length!==count||parts.results.some((r:any,i:number)=>r.chunk_index!==i))throw Error('COPY_INCOMPLETE');
 const data=JSON.parse(parts.results.map((r:any)=>r.payload).join('')),previous=await readSnapshot<any>(key,true);
 assertSnapshotIntegrity(key,data,date,previous);assertPublication(key,data,date,previous);
 const pointer='@chunks:'+generation+':'+count;
 const r=await d.prepare('INSERT INTO data_snapshots (key,payload,data_date,updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,data_date=excluded.data_date,updated_at=excluded.updated_at WHERE data_snapshots.payload=? AND (data_snapshots.data_date IS NULL OR excluded.data_date>=data_snapshots.data_date)').bind(key,pointer,date,Math.max(Date.now(),(previous?.updatedAt||0)+1),previous?.generation||'').run();
 if(r.meta.changes===0&&(await readSnapshot<any>(key,true))?.generation!==pointer)throw Error('COPY_PUBLICATION_CONFLICT');
 const saved=await readSnapshot<any>(key,true);if(saved?.generation!==pointer)throw Error('COPY_READBACK_FAILED');return saved.data;
}
export async function materializeInstitutionalBatch(day:any,cursor:number,limit=WRITER_CONFIG.batchSize){
 validatedBatchSize(limit);const d=db(),rows=day.rows.slice(cursor,cursor+limit);if(!rows.length)return {cursor,done:true,count:0};
 assertPublication('institutional-history:market:'+day.market+':'+day.tradeDate,{...day,rows},day.tradeDate,null);
 const results=await d.batch(rows.map((r:any)=>d.prepare('INSERT INTO institutional_daily_history (symbol,market,trade_date,"foreign",investment_trust,dealer,total_institutional,source,updated_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(symbol,market,trade_date) DO UPDATE SET "foreign"=excluded."foreign",investment_trust=excluded.investment_trust,dealer=excluded.dealer,total_institutional=excluded.total_institutional,source=excluded.source,updated_at=excluded.updated_at WHERE institutional_daily_history."foreign" IS NOT excluded."foreign" OR institutional_daily_history.investment_trust IS NOT excluded.investment_trust OR institutional_daily_history.dealer IS NOT excluded.dealer OR institutional_daily_history.total_institutional IS NOT excluded.total_institutional').bind(r.id,day.market,day.tradeDate,r.foreign,r.trust,r.dealer,r.total,r.source||day.source,Date.now())));
 const found=await d.prepare(`SELECT symbol,"foreign",investment_trust,dealer,total_institutional FROM institutional_daily_history WHERE market=? AND trade_date=? AND symbol IN (${rows.map(()=>'?').join(',')})`).bind(day.market,day.tradeDate,...rows.map((r:any)=>r.id)).all<any>();
 const byId=new Map((found.results||[]).map((r:any)=>[r.symbol,r]));if(rows.some((r:any)=>{const v:any=byId.get(r.id);return !v||v.foreign!==r.foreign||v.investment_trust!==r.trust||v.dealer!==r.dealer||v.total_institutional!==r.total}))throw Error('INSTITUTIONAL_BATCH_READBACK');
 return {cursor:cursor+rows.length,done:cursor+rows.length===day.rows.length,count:rows.length,sqlStatements:rows.length+1,written:results.filter(r=>r.meta.changes).length};
}
export function schedulerEligibility(gates:{local:boolean;deployed:boolean;productionWrite:boolean;publish:boolean;replication:boolean;resourceFailure:boolean}){return Object.values({...gates,resourceFailure:!gates.resourceFailure}).every(Boolean);}
