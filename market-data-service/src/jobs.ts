import type {Database, D1Result, Env, Job, Provenance, Statement} from './types';
import {bytes, canonical, chainNext, EMPTY_CHAIN, HttpError, LIMITS, sha256} from './format';
import {fencedBatch, LIVE_LEASE, ownsLease} from './fencing';
import {checkDate, extractDay, fetchOfficialDay, twseUrl, validateRows} from './twse';

const JOB_COLUMNS='id,request_hash,version_id,trade_date,provenance,stage,total_items,cursor,processed_items,excluded_items,filtered_items,chain,verify_cursor,verify_chain,lease_token,lease_until,last_error,last_metrics,created_at,updated_at,fetch_attempts,next_attempt_at';
type StoredRow={symbol:string;ordinal:number;payload:string;sha256:string};
export const getJob=(db:Database,id:string)=>db.prepare(`SELECT ${JOB_COLUMNS} FROM jobs WHERE id=?`).bind(id).first<Job>();
export function publicJob(job:Job) {
  const {lease_token:_lease,request_hash:_hash,...safe}=job;
  return {...safe,last_metrics:safe.last_metrics?JSON.parse(safe.last_metrics):null};
}
export async function createJob(env:Env,input:any,local:boolean) {
  const date=String(input?.tradeDate||''), key=String(input?.idempotencyKey||''); checkDate(date);
  if(!/^[a-f0-9-]{36}$/.test(key)) throw new HttpError(400,'IDEMPOTENCY_KEY_REQUIRED');
  const provenance:Provenance=input.fixture===undefined?'official':'fixture';
  if(provenance==='fixture' && (!local||env.ALLOW_FIXTURES!=='1')) throw new HttpError(403,'FIXTURES_DISABLED');
  const table=provenance==='fixture'?extractDay(input.fixture,date,true):null;
  const requestHash=await sha256(canonical({date,provenance,table})), id=await sha256(key), version=await sha256('version:'+id), now=new Date().toISOString();
  const prior=await getJob(env.MARKET_DB,id);
  if(prior) {if(prior.request_hash!==requestHash) throw new HttpError(409,'IDEMPOTENCY_CONFLICT'); return publicJob(prior);}
  const existing=await env.MARKET_DB.prepare('SELECT id FROM jobs WHERE trade_date=? AND provenance=? AND stage IN (\'fetch\',\'write\',\'verify\',\'publish\')').bind(date,provenance).first();
  if(existing) throw new HttpError(409,'JOB_ALREADY_ACTIVE');
  try { await env.MARKET_DB.batch([
    env.MARKET_DB.prepare('INSERT INTO transaction_guards(slot,lease_valid,write_valid) VALUES(1,1,1)'),
    env.MARKET_DB.prepare('INSERT INTO quote_versions(id,trade_date,provenance,status,source,metadata,created_at) VALUES(?,?,?,\'staging\',?,?,?)').bind(version,date,provenance,provenance==='official'?twseUrl(date):'LOCAL FIXTURE — NOT OFFICIAL',canonical({dataset:'TWSE daily',schemaVersion:1}),now),
    env.MARKET_DB.prepare('UPDATE transaction_guards SET write_valid=(changes()=1) WHERE slot=1'),
    env.MARKET_DB.prepare('INSERT INTO jobs(id,request_hash,version_id,trade_date,provenance,stage,raw_json,total_items,chain,verify_chain,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,requestHash,version,date,provenance,table?'write':'fetch',table?canonical(table):null,table?.data.length||0,EMPTY_CHAIN,EMPTY_CHAIN,now,now),
    env.MARKET_DB.prepare('UPDATE transaction_guards SET write_valid=(changes()=1) WHERE slot=1'),
    env.MARKET_DB.prepare('DELETE FROM transaction_guards WHERE slot=1'),
  ]); } catch(error) {
    // Unique job ID and one_active_job index arbitrate concurrent creators. The
    // entire batch (including its version insert) rolls back on conflict.
    const winner=await getJob(env.MARKET_DB,id);
    if(winner) {
      if(winner.request_hash!==requestHash) throw new HttpError(409,'IDEMPOTENCY_CONFLICT');
      return publicJob(winner);
    }
    const active=await env.MARKET_DB.prepare("SELECT id FROM jobs WHERE trade_date=? AND provenance=? AND stage IN ('fetch','write','verify','publish')").bind(date,provenance).first();
    if(active) throw new HttpError(409,'JOB_ALREADY_ACTIVE');
    throw error;
  }
  return publicJob((await getJob(env.MARKET_DB,id))!);
}

// All SQL work through this meter. Wall time is NOT a measurement of Worker CPU.
export class Meter implements Database {
  rowsRead=0; rowsWritten=0; sqlMs=0; statements=0;
  constructor(private db:Database) {}
  record(result:D1Result) {this.rowsRead+=result.meta.rows_read||0;this.rowsWritten+=result.meta.rows_written||0;this.sqlMs+=result.meta.duration||0;this.statements++;return result;}
  prepare(sql:string):Statement {
    const owner=this;
    const wrap=(statement:Statement):Statement=>({
      bind(...args:unknown[]){return wrap(statement.bind(...args));},
      async all<T>(){return owner.record(await statement.all()) as D1Result<T>;},
      async first<T>(column?:string){const result=owner.record(await statement.all());const row=result.results[0];return (column?row?.[column]??null:row??null) as T|null;},
      async run(){return owner.record(await statement.run());},
    });
    return wrap(this.db.prepare(sql));
  }
  // Never allow an unguarded mutation batch through the metered adapter.
  async batch(_statements:Statement[]):Promise<D1Result[]> {throw Error('USE_FENCED_BATCH');}
}

export async function stepJob(env:Env,id:string,batch:number=LIMITS.batch,hooks?:{afterWrite?:()=>void},retryPolicy={attempts:3,baseSeconds:30,maxSeconds:300}) {
  if(!Number.isInteger(batch)||batch<1||batch>LIMITS.maxBatch) throw new HttpError(400,'BATCH_LIMIT');
  const db=new Meter(env.MARKET_DB), started=performance.now(), now=Math.floor(Date.now()/1000), token=crypto.randomUUID();
  let job=await getJob(db,id);
  if(!job) throw new HttpError(404,'JOB_NOT_FOUND');
  if(['complete','failed','resource_exceeded'].includes(job.stage)) return {job:publicJob(job),skipped:true};
  const locked=await db.prepare("UPDATE jobs SET lease_token=?,lease_until=unixepoch()+? WHERE id=? AND lease_until<=unixepoch() AND stage NOT IN ('complete','failed','resource_exceeded') RETURNING id").bind(token,LIMITS.leaseSeconds,id).first();
  if(!locked) throw new HttpError(409,'JOB_LEASED');
  job=(await getJob(db,id))!;
  const stage=job.stage;
  let failure:unknown;
  const mutate=async(items:{sql:string;args:unknown[];changes?:number}[])=>{
    return fencedBatch(env.MARKET_DB,id,token,items,result=>db.record(result));
  };
  const updateJob=async(set:string,args:unknown[],clearError=true)=>mutate([{sql:`UPDATE jobs SET ${set}${clearError?',last_error=NULL':''} WHERE ${LIVE_LEASE}`,args:[...args,id,token],changes:1}]);
  try {
    if(stage==='fetch') {
      if(env.ALLOW_OFFICIAL_FETCH!=='1') throw new HttpError(403,'OFFICIAL_FETCH_DISABLED');
      const retry=await db.prepare('SELECT fetch_attempts,next_attempt_at FROM jobs WHERE id=?').bind(id).first<{fetch_attempts:number;next_attempt_at:number}>();
      if(retry!.fetch_attempts>=retryPolicy.attempts) throw new HttpError(409,'FETCH_RETRY_EXHAUSTED');
      if(retry!.next_attempt_at>now) throw new HttpError(429,'FETCH_BACKOFF');
      await updateJob('fetch_attempts=fetch_attempts+1,next_attempt_at=?',[now+Math.min(retryPolicy.maxSeconds,retryPolicy.baseSeconds*2**retry!.fetch_attempts)]);
      const fetched=await fetchOfficialDay(job.trade_date);
      await updateJob("raw_json=?,total_items=?,stage='write'",[canonical(fetched.table),fetched.table.data.length]);
    } else if(stage==='write') {
      const end=Math.min(job.cursor+batch,job.total_items);
      const raw=await db.prepare('SELECT e.value FROM jobs j, json_each(j.raw_json,\'$.data\') e WHERE j.id=? AND CAST(e.key AS INTEGER)>=? AND CAST(e.key AS INTEGER)<? ORDER BY CAST(e.key AS INTEGER)').bind(id,job.cursor,end).all<{value:string}>();
      const fields=await db.prepare('SELECT json_extract(raw_json,\'$.fields\') AS fields FROM jobs WHERE id=?').bind(id).first<{fields:string}>();
      if(raw.results.length!==end-job.cursor) throw Error('RAW_CHECKPOINT_COUNT_MISMATCH');
      const result=validateRows(JSON.parse(fields!.fields),raw.results.map(r=>JSON.parse(r.value)),job.trade_date,job.provenance==='fixture');
      let chain=job.chain, ordinal=job.processed_items;
      const rows:StoredRow[]=[];
      for(const quote of result.rows) {
        const payload=canonical(quote), hash=await sha256(payload);
        if(bytes(payload).length>LIMITS.maxRowBytes) throw Error('NORMALIZED_ROW_SIZE_LIMIT');
        rows.push({symbol:quote.symbol,ordinal:ordinal++,payload,sha256:hash}); chain=await chainNext(chain,hash);
      }
      if(rows.length) {
        const inserts=await mutate(rows.map(row=>({sql:'INSERT INTO quotes(version_id,symbol,ordinal,payload,sha256) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM jobs WHERE id=? AND lease_token=? AND lease_until>unixepoch()) ON CONFLICT DO NOTHING',args:[job!.version_id,row.symbol,row.ordinal,row.payload,row.sha256,id,token]})));
        if(inserts.some(r=>r.meta.changes!==0&&r.meta.changes!==1)) throw Error('BATCH_INSERT_COUNT_INVALID');
        const read=await db.prepare('SELECT symbol,ordinal,payload,sha256 FROM quotes WHERE version_id=? AND ordinal>=? AND ordinal<? ORDER BY ordinal').bind(job.version_id,job.processed_items,ordinal).all<StoredRow>();
        if(!await ownsLease(db,id,token)) throw new HttpError(409,'LEASE_LOST');
        if(canonical(read.results)!==canonical(rows)) throw Error('BATCH_READBACK_MISMATCH');
      }
      hooks?.afterWrite?.(); // Unit-test injection only; never reachable from HTTP input/config.
      const excluded=job.excluded_items+result.excluded, filtered=job.filtered_items+result.filtered;
      const priorMetadata=await db.prepare('SELECT metadata FROM quote_versions WHERE id=?').bind(job.version_id).first<{metadata:string}>();
      const previousMetadata=JSON.parse(priorMetadata!.metadata);
      const exclusions=[...(previousMetadata.exclusions||[]),...result.exclusions];
      const filteredSecurities=[...(previousMetadata.filteredSecurities||[]),...result.filteredSecurities];
      const done=end===job.total_items;
      if(done && (!ordinal||ordinal+excluded+filtered!==job.total_items)) throw Error('FINAL_ROW_COUNT_INVALID');
      const updates=[{sql:'UPDATE jobs SET cursor=?,processed_items=?,excluded_items=?,filtered_items=?,chain=?,stage=?,last_error=NULL WHERE id=? AND lease_token=? AND lease_until>unixepoch()',args:[end,ordinal,excluded,filtered,chain,done?'verify':'write',id,token],changes:1}];
      if(done) updates.push({sql:'UPDATE quote_versions SET status=\'sealed\',record_count=?,root_hash=?,metadata=? WHERE id=? AND status=\'staging\' AND EXISTS(SELECT 1 FROM jobs WHERE id=? AND lease_token=? AND lease_until>unixepoch())',args:[ordinal,chain,canonical({dataset:'TWSE daily',schemaVersion:1,integrityVersion:'integrity-v1',sourceRecordCount:job.total_items,excludedUnpriced:excluded,exclusions,filteredSecurities,filteredOutsideCanonicalSymbolScope:filtered,completeness:'partial',missing:['dated trusted previous reference',...(excluded?['official OHLC unavailable for excluded securities']:[])],volumeUnit:'shares',turnoverUnit:'TWD'}),job.version_id,id,token],changes:1});
      else updates.push({sql:'UPDATE quote_versions SET metadata=? WHERE id=? AND status=\'staging\' AND EXISTS(SELECT 1 FROM jobs WHERE id=? AND lease_token=? AND lease_until>unixepoch())',args:[canonical({dataset:'TWSE daily',schemaVersion:1,exclusions,filteredSecurities}),job.version_id,id,token],changes:1});
      const changed=await mutate(updates);
      if(changed[0].meta.changes!==1) throw new HttpError(409,'LEASE_LOST');
    } else if(stage==='verify') {
      const rows=await db.prepare('SELECT symbol,ordinal,payload,sha256 FROM quotes WHERE version_id=? AND ordinal>=? ORDER BY ordinal LIMIT ?').bind(job.version_id,job.verify_cursor,batch).all<StoredRow>();
      let cursor=job.verify_cursor, chain=job.verify_chain;
      for(const row of rows.results) {
        if(row.ordinal!==cursor++||await sha256(row.payload)!==row.sha256) throw Error('VERIFY_ROW_HASH_INVALID');
        chain=await chainNext(chain,row.sha256);
      }
      const done=cursor===job.processed_items;
      if(!rows.results.length||cursor>job.processed_items||done&&chain!==job.chain) throw Error('VERIFY_ROOT_INVALID');
      await updateJob('verify_cursor=?,verify_chain=?,stage=?',[cursor,chain,done?'publish':'verify']);
    } else if(stage==='publish') {
      if(job.cursor!==job.total_items||job.verify_cursor!==job.processed_items||job.verify_chain!==job.chain) throw Error('PUBLISH_CHECKPOINT_INVALID');
      const previous=await db.prepare('SELECT version_id FROM publications WHERE trade_date=? AND provenance=?').bind(job.trade_date,job.provenance).first<{version_id:string}>();
      if(previous&&previous.version_id!==job.version_id) throw new HttpError(409,'DATE_ALREADY_PUBLISHED_IMMUTABLE');
      // D1 batch is atomic: no reader can see a partially published version.
      await mutate([
        {sql:'UPDATE quote_versions SET status=\'published\',published_at=? WHERE id=? AND status=\'sealed\' AND EXISTS(SELECT 1 FROM jobs WHERE id=? AND lease_token=? AND lease_until>unixepoch())',args:[new Date().toISOString(),job.version_id,id,token],changes:1},
        {sql:'INSERT INTO publications(trade_date,provenance,version_id) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM jobs WHERE id=? AND lease_token=? AND lease_until>unixepoch())',args:[job.trade_date,job.provenance,job.version_id,id,token],changes:1},
        {sql:'UPDATE jobs SET stage=\'complete\',raw_json=NULL,last_error=NULL WHERE id=? AND lease_token=? AND lease_until>unixepoch()',args:[id,token],changes:1},
      ]);
      const readback=await db.prepare('SELECT version_id FROM publications WHERE trade_date=? AND provenance=?').bind(job.trade_date,job.provenance).first<{version_id:string}>();
      if(readback?.version_id!==job.version_id) throw Error('PUBLICATION_READBACK_FAILED');
    } else throw Error('JOB_STAGE_INVALID');
  } catch(error) {
    failure=error;
    if(!await ownsLease(db,id,token)) throw new HttpError(409,'LEASE_LOST');
    if(error instanceof HttpError&&error.message==='LEASE_LOST') throw error;
    const message=error instanceof Error?error.message:'STEP_FAILED';
    const resource=/1102|exceeded resource|resource_exceeded/i.test(message);
    const transient=/^OFFICIAL_HTTP_(429|5\d\d)$|^OFFICIAL_(TIMEOUT|NETWORK_ERROR|NOT_YET_PUBLISHED)$|simulated interruption/i.test(message);
    // Do not persist provider bodies, SQL strings, tokens, or stack traces.
    const safe=resource?'RESOURCE_EXCEEDED':/^[A-Z0-9_]+$/.test(message)?message:transient?'TRANSIENT_SOURCE_OR_INTERRUPTION':'STEP_FAILED';
    const resumable=transient||['OFFICIAL_FETCH_DISABLED','FETCH_BACKOFF'].includes(message);
    await updateJob('stage=?,last_error=?',[resource?'resource_exceeded':resumable?stage:'failed',safe],false);
    throw error instanceof HttpError?error:new HttpError(resource?503:transient?502:422,safe);
  } finally {
    const metrics={stage,batchLimit:batch,wallMs:Math.round((performance.now()-started)*100)/100,sqlStatements:db.statements+1,rowsRead:db.rowsRead,rowsWritten:db.rowsWritten,sqlMs:db.sqlMs,cpuMs:null,memoryBytes:null};
    // A stale owner must not even clear a successor's lease or metrics. A zero
    // count means no write; expired leases are reclaimed by the next invocation.
    const released=await db.prepare(`UPDATE jobs SET lease_token=NULL,lease_until=0,last_metrics=?,updated_at=? WHERE ${LIVE_LEASE}`).bind(canonical(metrics),new Date().toISOString(),id,token).run();
    if(released.meta.changes!==1&&!failure) throw new HttpError(409,'LEASE_LOST');
    console.log(JSON.stringify({event:'market_job_step',jobId:id,...metrics}));
  }
  return {job:publicJob((await getJob(db,id))!),skipped:false};
}
