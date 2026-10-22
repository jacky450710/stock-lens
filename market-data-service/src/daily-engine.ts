import type {Env} from './types';
import {HttpError,sha256} from './format';
import {validDate} from '../../lib/data-integrity';
import {marketSession} from '../../lib/market-session';
import {createJob,stepJob,getJob} from './jobs';
import {datasetStep} from './dataset-jobs';
import {DATASETS,type Dataset} from './dataset-sources';
/** Dates are candidates, never claimed trading sessions until their official response validates. */
export function requestedDay(date:unknown,now=new Date()){
 const session=marketSession(now);const target=typeof date==='string'?date:session.candidateDate;
 if(!validDate(target)||target>session.candidateDate||Date.parse(session.calendarDate)-Date.parse(target)>20*86400000)throw new HttpError(400,'BOUNDED_TRADE_DATE_REQUIRED');
 if([0,6].includes(new Date(target+'T00:00:00Z').getUTCDay()))throw new HttpError(400,'WEEKEND_NOT_CANDIDATE');
 return {target,session};
}
export async function engineStep(env:Env,input:{dataset?:Dataset;date?:string;scheduled?:boolean}={}){
 if(env.DATASET_ENGINE_ENABLED!=='1'||env.SERVICE_ENABLED!=='1'||env.ALLOW_FIXTURES!=='0'||env.ALLOW_OFFICIAL_FETCH!=='1')throw new HttpError(503,'DATASET_ENGINE_DISABLED');
 const {target,session}=requestedDay(input.date);let date=target;
 if(input.scheduled&&(env.ENGINE_SCHEDULE_ENABLED!=='1'||!/^\d{10}$/.test(env.TEST_SCHEDULE_UNTIL||'')||Number(env.TEST_SCHEDULE_UNTIL)<=Date.now()/1000))return {status:'schedule-disabled-or-expired',steps:0,date};
 let dataset=input.dataset;
 if(dataset&&!DATASETS.includes(dataset))throw new HttpError(400,'DATASET_INVALID');
 if(!session.canCheckDaily){
  // Resume validated checkpoints outside the fetch window, without contacting a provider.
  if(input.scheduled){
   const ready=await env.MARKET_DB.prepare(`SELECT dataset,trade_date FROM (
    SELECT 'TWSE:price' AS dataset,trade_date,lease_until,stage FROM jobs WHERE provenance='official'
    UNION ALL SELECT dataset,trade_date,lease_until,stage FROM dataset_jobs
   ) WHERE stage IN ('write','verify','publish') AND lease_until<=unixepoch() AND trade_date<=? AND (? IS NULL OR dataset=?) ORDER BY trade_date,dataset LIMIT 1`).bind(target,dataset||null,dataset||null).first<{dataset:Dataset;trade_date:string}>();
   if(ready){dataset=ready.dataset;date=ready.trade_date;}
   else return {status:'waiting-official-check-window',steps:0,reason:session.reason,date};
  }else return {status:'waiting-official-check-window',steps:0,reason:session.reason,date};
 }

 if(!dataset){
  const turn=await env.MARKET_DB.prepare('INSERT INTO engine_state(id,cursor) VALUES(1,0) ON CONFLICT(id) DO UPDATE SET cursor=(cursor+1)%4 RETURNING cursor').first<{cursor:number}>();
  for(let offset=0;offset<4;offset++){
   const candidate=DATASETS[(turn!.cursor+offset)%4],table=candidate==='TWSE:price'?'jobs':'dataset_jobs';
   const where=candidate==='TWSE:price'?"provenance='official'":"dataset=?";
   const args=candidate==='TWSE:price'?[]:[candidate];
   // Continue an already validated date across midnight; never strand an old checkpoint.
   const pending=await env.MARKET_DB.prepare(`SELECT trade_date,stage,next_attempt_at,lease_until FROM ${table} WHERE ${where} AND stage IN ('fetch','write','verify','publish') AND trade_date<=? ORDER BY trade_date LIMIT 1`).bind(...args,target).first<any>();
   if(pending){if(pending.lease_until>Date.now()/1000||pending.stage==='fetch'&&pending.next_attempt_at>Date.now()/1000)continue;dataset=candidate;date=pending.trade_date;break;}
   const prior=await env.MARKET_DB.prepare(`SELECT stage FROM ${table} WHERE ${where} AND trade_date=? ORDER BY created_at LIMIT 1`).bind(...args,target).first<{stage:string}>();
   if(prior)continue; // terminal failed/published dates require no new fetch or replacement version
   dataset=candidate;break;
  }
  if(!dataset)return {date:target,status:'idle-or-source-cooldown',steps:0};
 }
 if(dataset!=='TWSE:price'){
  try{return {dataset,date,...await datasetStep(env,dataset,date)};}catch(e){if(input.scheduled)return {dataset,date,status:'source-or-job-error',errorCode:e instanceof HttpError?e.message:'DATASET_STEP_FAILED',steps:1};throw e;}
 }
 const published=await env.MARKET_DB.prepare("SELECT version_id FROM publications WHERE trade_date=? AND provenance='official'").bind(date).first<{version_id:string}>();
 if(published)return {dataset,date,status:'published',generation:published.version_id,steps:0};
 const existing=await env.MARKET_DB.prepare("SELECT id FROM jobs WHERE trade_date=? AND provenance='official' ORDER BY created_at LIMIT 1").bind(date).first<{id:string}>();
 const digest=await sha256('stock-lens-market-data-test:TWSE:official:'+date),key=digest.slice(0,32).replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/,'$1-$2-$3-$4-$5');
 const job=existing?await getJob(env.MARKET_DB,existing.id):await createJob(env,{tradeDate:date,idempotencyKey:key},false);
 if(!job)throw new HttpError(500,'JOB_NOT_FOUND');
 if(['failed','resource_exceeded'].includes(job.stage))return {dataset,date,status:job.stage,jobId:job.id,steps:0,requiresOperator:true};
 const retry=await env.MARKET_DB.prepare('SELECT next_attempt_at FROM jobs WHERE id=?').bind(job.id).first<{next_attempt_at:number}>();
 if(job.stage==='fetch'&&retry!.next_attempt_at>Date.now()/1000)return {dataset,date,jobId:job.id,status:'waiting-source-cooldown',steps:0};
 try{const r=await stepJob(env,job.id,25,undefined,{attempts:16,baseSeconds:900,maxSeconds:900});return {dataset,date,status:r.job.stage,jobId:job.id,steps:1};}
 catch(e){if(input.scheduled)return {dataset,date,status:'source-or-job-error',errorCode:e instanceof HttpError?e.message:'DATASET_STEP_FAILED',steps:1};throw e;}
}
