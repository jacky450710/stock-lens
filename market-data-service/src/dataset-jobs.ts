import type {Env,Database} from './types';
import {canonical,chainNext,EMPTY_CHAIN,sha256,bytes,HttpError,LIMITS} from './format';
import {fetchDataset,type Dataset,type DatasetInput} from './dataset-sources';
import {checkDate} from './twse';
type Job={id:string;version_id:string;dataset:Exclude<Dataset,'TWSE:price'>;trade_date:string;stage:string;cursor:number;total_items:number;chain:string;verify_cursor:number;verify_chain:string;fetch_attempts:number;next_attempt_at:number;lease_token:string|null;lease_until:number;last_error:string|null;created_at:string;updated_at:string;completed_at:string|null};
const columns='id,version_id,dataset,trade_date,stage,cursor,total_items,chain,verify_cursor,verify_chain,fetch_attempts,next_attempt_at,lease_token,lease_until,last_error,created_at,updated_at,completed_at';
const live='id=? AND lease_token=? AND lease_until>unixepoch()';
const get=(db:Database,id:string)=>db.prepare(`SELECT ${columns} FROM dataset_jobs WHERE id=?`).bind(id).first<Job>();
export function publicDatasetJob(j:Job){const {lease_token:_token,lease_until:_until,...safe}=j;return safe;}
async function owns(db:Database,id:string,token:string){return !!await db.prepare(`SELECT id FROM dataset_jobs WHERE ${live}`).bind(id,token).first();}
async function fenced(db:Database,id:string,token:string,items:{sql:string;args:any[];changes?:number}[]){
 const valid=`EXISTS(SELECT 1 FROM dataset_jobs WHERE ${live})`;
 const statements=[db.prepare(`INSERT INTO transaction_guards VALUES(1,${valid},1)`).bind(id,token)];
 for(const item of items){statements.push(db.prepare(item.sql).bind(...item.args));if(item.changes!==undefined)statements.push(db.prepare(`UPDATE transaction_guards SET write_valid=(changes()=?),lease_valid=${valid} WHERE slot=1`).bind(item.changes,id,token));}
 statements.push(db.prepare(`UPDATE transaction_guards SET lease_valid=${valid} WHERE slot=1`).bind(id,token),db.prepare('DELETE FROM transaction_guards WHERE slot=1'));
 try{const results=await db.batch(statements);if(results.some(r=>!r.success))throw Error('ATOMIC_BATCH_FAILED');}catch(e){if(!await owns(db,id,token)||/lease_fence/.test(String(e)))throw new HttpError(409,'LEASE_LOST');throw e;}
}
/** At most one network fetch OR one 25-row write/verify checkpoint per call. */
export async function datasetStep(env:Env,dataset:Exclude<Dataset,'TWSE:price'>,date:string,provider=fetchDataset,hooks?:{afterRows?:()=>void}){
 if(env.SERVICE_ENABLED!=='1'||env.ALLOW_OFFICIAL_FETCH!=='1'||env.ALLOW_FIXTURES!=='0'||env.DATASET_ENGINE_ENABLED!=='1')throw new HttpError(503,'DATASET_ENGINE_DISABLED');
 checkDate(date);if(!['TPEx:price','TWSE:institutional','TPEx:institutional'].includes(dataset))throw new HttpError(400,'DATASET_INVALID');
 const db=env.MARKET_DB,id=await sha256('dataset-job-v1:'+dataset+':'+date),version=await sha256('dataset-version-v1:'+id),now=new Date().toISOString();
 let job=await get(db,id);
 if(!job){
  try{await db.batch([db.prepare("INSERT INTO dataset_versions(id,dataset,trade_date,status,metadata,created_at) VALUES(?,?,?,'staging','{}',?)").bind(version,dataset,date,now),db.prepare("INSERT INTO dataset_jobs(id,version_id,dataset,trade_date,stage,chain,verify_chain,created_at,updated_at) VALUES(?,?,?,?,'fetch',?,?,?,?)").bind(id,version,dataset,date,EMPTY_CHAIN,EMPTY_CHAIN,now,now)]);}catch(e){if(!await get(db,id))throw e;}
  job=(await get(db,id))!;
 }
 if(['complete','failed'].includes(job.stage))return {job:publicDatasetJob(job),steps:0};
 if(job.stage==='fetch'&&job.next_attempt_at>Math.floor(Date.now()/1000))return {job:publicDatasetJob(job),steps:0};
 const token=crypto.randomUUID();const acquired=await db.prepare(`UPDATE dataset_jobs SET lease_token=?,lease_until=unixepoch()+30 WHERE id=? AND lease_until<=unixepoch() RETURNING id`).bind(token,id).first();if(!acquired)throw new HttpError(409,'JOB_LEASED');
 job=(await get(db,id))!;
 const mutate=(items:{sql:string;args:any[];changes?:number}[])=>fenced(db,id,token,items);
 const update=(set:string,args:any[])=>mutate([{sql:`UPDATE dataset_jobs SET ${set},updated_at=? WHERE ${live}`,args:[...args,new Date().toISOString(),id,token],changes:1}]);
 try{
  if(job.stage==='fetch'){
   if(job.fetch_attempts>=16)throw new HttpError(409,'FETCH_RETRY_EXHAUSTED');
   await update('fetch_attempts=fetch_attempts+1,next_attempt_at=unixepoch()+900',[]);
   const input:DatasetInput=await provider(dataset,date),seen=new Set<string>();
   if(!input.rows.length||input.rows.length>2000)throw new HttpError(422,'DATASET_COUNT_INVALID');
   const rows=input.rows.map(row=>{const symbol=String(row.symbol||row.id);if(!/^\d{4,6}$/.test(symbol)||seen.has(symbol)||(row.tradeDate||row.date)!==date||!['TWSE','上市'].includes(row.market)&&dataset.startsWith('TWSE:')||!['TPEx','上櫃'].includes(row.market)&&dataset.startsWith('TPEx:'))throw new HttpError(422,'DATASET_IDENTITY_INVALID');seen.add(symbol);return row;}).sort((a,b)=>String(a.symbol||a.id).localeCompare(String(b.symbol||b.id)));
   const raw=canonical(rows);if(bytes(raw).length>LIMITS.maxBytes)throw new HttpError(413,'DATASET_BYTES_LIMIT');
   await mutate([{sql:`UPDATE dataset_versions SET metadata=? WHERE id=? AND status='staging'`,args:[canonical({...input.metadata,dataset,date,completeness:'partial'}),version],changes:1},{sql:`UPDATE dataset_jobs SET raw_json=?,total_items=?,stage='write',last_error=NULL WHERE ${live}`,args:[raw,rows.length,id,token],changes:1}]);
  }else if(job.stage==='write'){
   const result=await db.prepare("SELECT e.value FROM dataset_jobs j,json_each(j.raw_json) e WHERE j.id=? AND CAST(e.key AS INTEGER)>=? AND CAST(e.key AS INTEGER)<? ORDER BY CAST(e.key AS INTEGER)").bind(id,job.cursor,job.cursor+25).all<{value:string}>();
   if(result.results.length!==Math.min(25,job.total_items-job.cursor))throw new HttpError(422,'DATASET_CHECKPOINT_COUNT_INVALID');
   let chain=job.chain,cursor=job.cursor;const rows=[];
   for(const item of result.results){const row=JSON.parse(item.value),payload=canonical(row),hash=await sha256(payload);if(bytes(payload).length>LIMITS.maxRowBytes)throw new HttpError(413,'DATASET_ROW_BYTES_LIMIT');rows.push({symbol:String(row.symbol||row.id),ordinal:cursor++,payload,hash});chain=await chainNext(chain,hash);}
   await mutate(rows.map(r=>({sql:'INSERT INTO dataset_records(version_id,symbol,ordinal,payload,sha256) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING',args:[version,r.symbol,r.ordinal,r.payload,r.hash]})));
   const read=await db.prepare('SELECT symbol,ordinal,payload,sha256 AS hash FROM dataset_records WHERE version_id=? AND ordinal>=? AND ordinal<? ORDER BY ordinal').bind(version,job.cursor,cursor).all();
   if(!await owns(db,id,token))throw new HttpError(409,'LEASE_LOST');if(canonical(read.results)!==canonical(rows))throw new HttpError(422,'DATASET_READBACK_INVALID');
   hooks?.afterRows?.();
   const done=cursor===job.total_items;
   const items=[{sql:`UPDATE dataset_jobs SET cursor=?,chain=?,stage=?,last_error=NULL WHERE ${live}`,args:[cursor,chain,done?'verify':'write',id,token],changes:1}];
   if(done)items.push({sql:"UPDATE dataset_versions SET record_count=?,root_hash=?,status='sealed' WHERE id=? AND status='staging'",args:[cursor,chain,version],changes:1});
   await mutate(items);
  }else if(job.stage==='verify'){
   const rows=await db.prepare('SELECT ordinal,payload,sha256 FROM dataset_records WHERE version_id=? AND ordinal>=? ORDER BY ordinal LIMIT 25').bind(version,job.verify_cursor).all<{ordinal:number;payload:string;sha256:string}>();let cursor=job.verify_cursor,chain=job.verify_chain;
   for(const r of rows.results){if(r.ordinal!==cursor++||await sha256(r.payload)!==r.sha256)throw new HttpError(422,'DATASET_HASH_INVALID');chain=await chainNext(chain,r.sha256);}
   if(!rows.results.length||cursor>job.total_items||cursor===job.total_items&&chain!==job.chain)throw new HttpError(422,'DATASET_ROOT_INVALID');
   await update('verify_cursor=?,verify_chain=?,stage=?',[cursor,chain,cursor===job.total_items?'publish':'verify']);
  }else if(job.stage==='publish'){
   if(job.cursor!==job.total_items||job.verify_cursor!==job.total_items||job.chain!==job.verify_chain)throw new HttpError(422,'DATASET_PUBLISH_CHECKPOINT_INVALID');
   await mutate([{sql:"UPDATE dataset_versions SET status='published',published_at=? WHERE id=? AND status='sealed'",args:[new Date().toISOString(),version],changes:1},{sql:'INSERT INTO dataset_publications(dataset,trade_date,version_id) VALUES(?,?,?)',args:[dataset,date,version],changes:1},{sql:`UPDATE dataset_jobs SET stage='complete',raw_json=NULL,last_error=NULL,completed_at=? WHERE ${live}`,args:[new Date().toISOString(),id,token],changes:1}]);
  }else throw new HttpError(422,'DATASET_STAGE_INVALID');
 }catch(e){
  if(!await owns(db,id,token))throw new HttpError(409,'LEASE_LOST');
  const raw=e instanceof Error?e.message:'DATASET_STEP_FAILED';const code=/1102|exceeded resource|resource_exceeded/i.test(raw)?'RESOURCE_EXCEEDED':/^[A-Z0-9_]+$/.test(raw)?raw:e instanceof TypeError?'SOURCE_NETWORK_ERROR':'DATASET_STEP_FAILED';
  const transient=/HTTP_(429|5\d\d)$|TIMEOUT|NETWORK|NOT_YET_PUBLISHED|DATE_UNAVAILABLE|SIMULATED_INTERRUPTION/.test(code)||e instanceof DOMException&&e.name==='TimeoutError';
  await update('stage=?,last_error=?',[transient?job.stage:'failed',transient&&code==='DATASET_STEP_FAILED'?'SOURCE_TIMEOUT':code]);
  throw new HttpError(transient?502:422,code);
 }finally{
  const r=await db.prepare(`UPDATE dataset_jobs SET lease_token=NULL,lease_until=0,updated_at=? WHERE ${live}`).bind(new Date().toISOString(),id,token).run();
  if(r.meta.changes!==1)throw new HttpError(409,'LEASE_LOST');
 }
 return {job:publicDatasetJob((await get(db,id))!),steps:1};
}
export {get as getDatasetJob};
