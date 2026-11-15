import {nativeDataset,describeNativePublication,verifyNativePublication,activateNativePublication} from './native-publication';
import {env} from 'cloudflare:workers';
import {readSnapshot} from './server-snapshot';
import {assertSnapshotIntegrity} from './data-integrity';
import {assertPublication,guardedSnapshot} from './publication-gate';

// A batch is a single invocation, not a loop over every batch in the dataset.
export const WRITER_CONFIG={release:'premium-writer-v25b-1',batchSize:25,maxBatchSize:50,maxCandidateBytes:1_500_000,maxRows:3000,maxBatchBytes:64_000,concurrency:1};
const db=()=>{const d=(env as any).DB as D1Database;if(!d)throw Error('WRITER_DB_UNAVAILABLE');return d;};
export async function checksum(text:string){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))).map(n=>n.toString(16).padStart(2,'0')).join('');}
export async function boundedText(response:Response,maxBytes:number){
 const length=Number(response.headers.get('content-length'));if(length>maxBytes)throw Error('SOURCE_BODY_TOO_LARGE');
 const reader=response.body?.getReader();if(!reader)return '';const decoder=new TextDecoder();let size=0,text='';
 try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBytes){await reader.cancel();throw Error('SOURCE_BODY_TOO_LARGE');}text+=decoder.decode(value,{stream:true});}return text+decoder.decode();}finally{reader.releaseLock();}
}
function textParts(text:string){const bytes=new TextEncoder().encode(text),parts:string[]=[];for(let start=0;start<bytes.length;){let end=Math.min(start+64000,bytes.length);while(end<bytes.length&&bytes[end]>=128&&bytes[end]<192)end--;parts.push(new TextDecoder('utf-8',{fatal:true}).decode(bytes.slice(start,end)));start=end;}return parts;}
function rowHeader(input:any,field:string){const header={...input};delete header[field];return header;}
function headerPrefix(header:any,field:string){const text=JSON.stringify(header);return text.slice(0,-1)+(text==='{}'?'':',')+JSON.stringify(field)+':[';}
export type RowWrite={key:string;date:string|null;inputKey:string;generation:string;header:any;rowField:string;totalItems:number;processedItems:number;cursor:number;batchSize:number;prefixChunks?:number;headerCursor?:number;lastWrite?:{index:number;digest:string;count:number};stage:'validate'|'write'|'header'|'publish'|'complete';batchId:string;chain:string;pending?:{text:string;digest:string;count:number;index:number};metrics?:any;partial?:boolean;publication?:any};
export function validatedBatchSize(n:number){if(!Number.isInteger(n)||n<1||n>WRITER_CONFIG.maxBatchSize)throw Error('WRITER_BATCH_SIZE_INVALID');return n;}
export async function beginRowWrite(key:string,data:any,date:string|null,jobId:string,batchSize=WRITER_CONFIG.batchSize):Promise<RowWrite>{
 validatedBatchSize(batchSize);if(nativeDataset(key)&&(data.recordCount!=null&&data.recordCount!==data.rows?.length||data.quarantine?.length))throw Error('NATIVE_PUBLICATION_COUNT_INVALID');if(!guardedSnapshot(key))throw Error('WRITER_KEY_NOT_GUARDED');
 const rowField=Array.isArray(data.rows)?'rows':Array.isArray(data.stocks)?'stocks':null;
 if(!rowField||!data[rowField].length||data[rowField].length>WRITER_CONFIG.maxRows){
  // Counts only: preserve the failure code/gate and never log source rows.
  const validationEvidence={snapshotKey:key,rowField,receivedCount:rowField?data[rowField].length:null,
   expectedMin:1,expectedMax:WRITER_CONFIG.maxRows,
   declaredCount:Number.isSafeInteger(data.count)?data.count:Number.isSafeInteger(data.recordCount)?data.recordCount:null,
   effectiveDate:date,reason:!rowField?'ROW_ARRAY_MISSING':data[rowField].length===0?'ROW_ARRAY_EMPTY':'ROW_LIMIT_EXCEEDED'};
  console.error('premium_writer_row_count_invalid',validationEvidence);
  throw Object.assign(Error('WRITER_ROW_COUNT_INVALID'),{validationEvidence});
 }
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
 const header=rowHeader(data,rowField),prefixChunks=textParts(headerPrefix(header,rowField)).length,smallHeader=new TextEncoder().encode(JSON.stringify(header)).byteLength<=16000?header:null;
 return {key,date,inputKey,generation:key+':'+Date.now()+':'+crypto.randomUUID(),header:smallHeader,prefixChunks,rowField,totalItems:data[rowField].length,processedItems:0,cursor:0,batchSize,stage:'validate',batchId:jobId+':'+(date||'undated')+':0',chain:'',metrics:{inputBytes:bytes}};
}
export async function stepRowWrite(job:RowWrite,normalize?:(rows:any[])=>Promise<any[]>,assertLease?:()=>Promise<void>):Promise<RowWrite>{
 const start=performance.now(),d=db();validatedBatchSize(job.batchSize);
 if(job.stage==='complete')return job;
 if(job.stage==='validate'){
  const input=(await readSnapshot<any>(job.inputKey,true))?.data;if(!input)throw Error('WRITER_INPUT_MISSING');
  const source=input[job.rowField].slice(job.cursor,job.cursor+job.batchSize),rows=normalize?await normalize(source):source;
  if(rows.length!==source.length)throw Error('WRITER_NORMALIZATION_DROPPED_ROWS');
  if(job.key.startsWith('institutional-history:')&&rows.some((r:any)=>![r.foreign,r.trust,r.dealer,r.total].every(Number.isFinite)))throw Error('WRITER_INSTITUTIONAL_PARTIAL');
  const header=job.header||rowHeader(input,job.rowField);
  if(header.quarantine?.length)throw Error('WRITER_SOURCE_QUARANTINE');
  if(job.key.startsWith('official-price-day:')){const partial=job.partial||header.completeness==='partial'||rows.some((r:any)=>!r.previousTradeDate||!(r.previousClose>0));job={...job,partial,...(job.header?{header:{...header,completeness:partial?'partial':'complete'}}:{})};header.completeness=partial?'partial':'complete';}
  const candidate={...header,[job.rowField]:rows};assertSnapshotIntegrity(job.key,candidate,job.date,null);assertPublication(job.key,candidate,job.date,null);
  const text=JSON.stringify(rows).slice(1,-1),bytes=new TextEncoder().encode(text).byteLength;if(bytes>WRITER_CONFIG.maxBatchBytes)throw Error('WRITER_BATCH_TOO_LARGE');
  if(new TextEncoder().encode(JSON.stringify({header:job.header,text})).byteLength>96000)throw Error('WRITER_CHECKPOINT_TOO_LARGE');
  return {...job,stage:'write',pending:{text,digest:await checksum(text),count:rows.length,index:Math.floor(job.cursor/job.batchSize)},metrics:{...job.metrics,validationMs:performance.now()-start,requestItems:rows.length,bytes,sqlStatements:0}};
 }
 if(job.stage==='write'){
  await assertLease?.();
  const p=job.pending;if(!p||await checksum(p.text)!==p.digest)throw Error('WRITER_PENDING_CHECKSUM');
  const payload=(p.index?',':'')+p.text,index=p.index+(job.prefixChunks||1);
  const old=await d.prepare('SELECT payload FROM data_snapshot_chunks WHERE key=? AND chunk_index=?').bind(job.generation,index).first<any>();
  if(old&&old.payload!==payload)throw Error('WRITER_BATCH_CONFLICT');
  if(!old)await d.prepare('INSERT INTO data_snapshot_chunks (key,chunk_index,payload) VALUES (?,?,?) ON CONFLICT(key,chunk_index) DO NOTHING').bind(job.generation,index,payload).run();
  const saved=await d.prepare('SELECT payload FROM data_snapshot_chunks WHERE key=? AND chunk_index=?').bind(job.generation,index).first<any>();
  if(!saved||await checksum(saved.payload)!==await checksum(payload))throw Error('WRITER_READBACK_FAILED');
  const cursor=job.cursor+p.count;
  return {...job,lastWrite:{index,digest:await checksum(payload),count:p.count},pending:undefined,cursor,processedItems:cursor,stage:cursor===job.totalItems?(job.header?'publish':'header'):'validate',batchId:job.batchId.replace(/:\d+$/,':'+cursor),chain:await checksum(job.chain+':'+p.digest),metrics:{...job.metrics,writeMs:performance.now()-start,sqlStatements:old?2:3,skipped:!!old}};
 }
 const prefixCount=job.prefixChunks||1,count=Math.ceil(job.totalItems/job.batchSize);
 if(job.stage==='header'){
  const input=(await readSnapshot<any>(job.inputKey,true))?.data;if(!input)throw Error('WRITER_INPUT_MISSING');
  const header=rowHeader(input,job.rowField);if(job.partial)header.completeness='partial';const pieces=textParts(headerPrefix(header,job.rowField));if(pieces.length!==prefixCount)throw Error('WRITER_HEADER_COUNT');
  const cursor=job.headerCursor||0,next=Math.min(cursor+4,pieces.length);await assertLease?.();
  await d.batch(pieces.slice(cursor,next).map((part,i)=>d.prepare('INSERT INTO data_snapshot_chunks (key,chunk_index,payload) VALUES (?,?,?) ON CONFLICT(key,chunk_index) DO UPDATE SET payload=excluded.payload').bind(job.generation,cursor+i,part)));
  return {...job,headerCursor:next,stage:next===pieces.length?'publish':'header'};
 }
 // A published pointer can survive a lost response before the job checkpoint.
 // Verify the committed generation and finish without rewriting its chunks/pointer.
 const committed=await readSnapshot<any>(job.key,true),publishedPointer='@chunks:'+job.generation+':'+(count+prefixCount+1);
 if(committed?.generation===publishedPointer){
  const parts=await d.prepare('SELECT chunk_index,payload FROM data_snapshot_chunks WHERE key=? ORDER BY chunk_index').bind(job.generation).all<any>();
  if(parts.results?.length!==count+prefixCount+1||parts.results.some((r:any,i:number)=>r.chunk_index!==i)||committed.data[job.rowField]?.length!==job.totalItems)throw Error('WRITER_PUBLICATION_READBACK');
  let chain='';for(const r of parts.results.slice(prefixCount,-1)){const body=r.chunk_index===prefixCount?r.payload:r.payload.slice(1);chain=await checksum(chain+':'+await checksum(body));}if(chain!==job.chain)throw Error('WRITER_CHAIN_MISMATCH');
  assertSnapshotIntegrity(job.key,committed.data,job.date,null);assertPublication(job.key,committed.data,job.date,null);
  if(nativeDataset(job.key))await activateNativePublication(job.key,committed);
  return {...job,stage:'complete',metrics:{...job.metrics,publishMs:performance.now()-start,skipped:true,checksum:await checksum(JSON.stringify(committed.data))}};
 }
 // The final gate executes once, after bounded row/header writes. No old
 // 20-session computation is called while assembling or activating a pointer.
 const wrappers=[d.prepare('INSERT INTO data_snapshot_chunks (key,chunk_index,payload) VALUES (?,?,?) ON CONFLICT(key,chunk_index) DO UPDATE SET payload=excluded.payload').bind(job.generation,prefixCount+count,']}')];
 if(job.header){if(prefixCount!==1)throw Error('WRITER_HEADER_BUDGET');wrappers.push(d.prepare('INSERT INTO data_snapshot_chunks (key,chunk_index,payload) VALUES (?,?,?) ON CONFLICT(key,chunk_index) DO UPDATE SET payload=excluded.payload').bind(job.generation,0,headerPrefix(job.header,job.rowField)));}
 await d.batch(wrappers);
 const parts=await d.prepare('SELECT chunk_index,payload FROM data_snapshot_chunks WHERE key=? ORDER BY chunk_index').bind(job.generation).all<any>();
 if(parts.results?.length!==count+prefixCount+1||parts.results.some((r:any,i:number)=>r.chunk_index!==i))throw Error('WRITER_GENERATION_INCOMPLETE');
 let text=parts.results.map((r:any)=>r.payload).join('');if(new TextEncoder().encode(text).byteLength>3_000_000)throw Error('WRITER_PUBLICATION_BYTE_BUDGET');
 const candidate=JSON.parse(text);if(candidate[job.rowField].length!==job.totalItems)throw Error('WRITER_COUNT_MISMATCH');
 let chain='';for(const r of parts.results.slice(prefixCount,-1)){const body=r.chunk_index===prefixCount?r.payload:r.payload.slice(1);chain=await checksum(chain+':'+await checksum(body));}if(chain!==job.chain)throw Error('WRITER_CHAIN_MISMATCH');
 const previous=await readSnapshot<any>(job.key,true);assertSnapshotIntegrity(job.key,candidate,job.date,previous);assertPublication(job.key,candidate,job.date,previous);
 if(nativeDataset(job.key)){
  const publication=await describeNativePublication(job.key,candidate,job.date!);
  if(previous){const prior=await verifyNativePublication(job.key,previous.data,previous.dataDate!);if(prior.revision!==publication.revision)throw Error('NATIVE_PUBLICATION_REVISION_REVIEW_REQUIRED');const published=await activateNativePublication(job.key,previous);return {...job,stage:'complete',publication:published,metrics:{...job.metrics,skipped:true,checksum:prior.contentHash}};}
  if(prefixCount!==1)throw Error('NATIVE_PUBLICATION_HEADER_BUDGET');
  const header={...rowHeader(candidate,job.rowField),publication};const prefix=headerPrefix(header,job.rowField);
  if(new TextEncoder().encode(prefix).byteLength>16000)throw Error('NATIVE_PUBLICATION_HEADER_BUDGET');
  await d.prepare('INSERT INTO data_snapshot_chunks (key,chunk_index,payload) VALUES (?,?,?) ON CONFLICT(key,chunk_index) DO UPDATE SET payload=excluded.payload').bind(job.generation,0,prefix).run();
  parts.results[0].payload=prefix;text=parts.results.map((r:any)=>r.payload).join('');
 }
 const pointer='@chunks:'+job.generation+':'+(count+prefixCount+1);
 await assertLease?.();
 const result=await d.prepare('INSERT INTO data_snapshots (key,payload,data_date,updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,data_date=excluded.data_date,updated_at=excluded.updated_at WHERE data_snapshots.payload=? AND (data_snapshots.data_date IS NULL OR excluded.data_date>=data_snapshots.data_date)').bind(job.key,pointer,job.date,Math.max(Date.now(),(previous?.updatedAt||0)+1),previous?.generation||'').run();
 if(result.meta.changes===0){const active=await readSnapshot<any>(job.key,true);if(active?.generation!==pointer)throw Error('WRITER_PUBLICATION_CONFLICT');}
 const active=await readSnapshot<any>(job.key,true);if(active?.generation!==pointer||active.data[job.rowField].length!==job.totalItems)throw Error('WRITER_PUBLICATION_READBACK');
 if(nativeDataset(job.key))await activateNativePublication(job.key,active);
 return {...job,stage:'complete',metrics:{...job.metrics,publishMs:performance.now()-start,totalBytes:new TextEncoder().encode(text).byteLength,checksum:await checksum(text)}};
}

export function resourceExceeded(error:unknown){return /\b1102\b|exceeded resource|exceeded.*(?:cpu|memory)|RESOURCE_EXCEEDED/i.test(String(error));}
export function retryableSourceError(error:unknown){return !resourceExceeded(error)&&/timeout|timed out|abort|HTTP_(?:429|5\d\d)|network|ECONN/i.test(String(error));}
export async function publishCopiedGeneration(key:string,date:string|null,generation:string,count:number,expectedChain?:string){
 if(!guardedSnapshot(key)||!Number.isInteger(count)||count<1||count>96)throw Error('COPY_MANIFEST_INVALID');
 const d=db(),parts=await d.prepare('SELECT chunk_index,payload FROM data_snapshot_chunks WHERE key=? ORDER BY chunk_index').bind(generation).all<any>();
 if(parts.results?.length!==count||parts.results.some((r:any,i:number)=>r.chunk_index!==i))throw Error('COPY_INCOMPLETE');
 let chain='';for(const part of parts.results)chain=await checksum(chain+':'+await checksum(part.payload));if(expectedChain&&chain!==expectedChain)throw Error('COPY_CHECKSUM_MISMATCH');
 const encoded=parts.results.map((r:any)=>r.payload).join('');if(new TextEncoder().encode(encoded).byteLength>3_000_000)throw Error('COPY_PUBLICATION_BYTE_BUDGET');
 const data=JSON.parse(encoded),previous=await readSnapshot<any>(key,true);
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
