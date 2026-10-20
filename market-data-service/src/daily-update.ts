import type {Env} from './types';
import {createJob,stepJob} from './jobs';
import {HttpError,sha256} from './format';
import {latestCompletedDate} from '../../lib/data-integrity';

/** Normal-update candidate: one current day, one bounded step per invocation.
 * This is independent TEST D1 only; never an authorization for Sites Writer.
 */
export async function dailyUpdateStep(env:Env,input:{date?:string;scheduled?:boolean}={}){
 if(env.SERVICE_ENABLED!=='1'||env.ALLOW_OFFICIAL_FETCH!=='1'||env.ALLOW_FIXTURES!=='0')throw new HttpError(503,'OFFICIAL_UPDATE_DISABLED');
 if(input.scheduled){
  if(env.DAILY_UPDATE_ENABLED!=='1')return {status:'disabled',steps:0};
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Taipei',weekday:'short',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
  const hour=Number(parts.find(p=>p.type==='hour')?.value),weekday=parts.find(p=>p.type==='weekday')?.value;
  if(['Sat','Sun'].includes(weekday||'')||hour<16||hour>=20)return {status:'outside-after-close-window',steps:0};
 }
 const date=latestCompletedDate();
 if(input.date&&input.date!==date)throw new HttpError(400,'HISTORICAL_REPLAY_DISABLED');
 const published=await env.MARKET_DB.prepare("SELECT version_id FROM publications WHERE trade_date=? AND provenance='official'").bind(date).first<{version_id:string}>();
 if(published)return {market:'TWSE',date,status:'published',generation:published.version_id,completeness:'partial',steps:0};
 let job=await env.MARKET_DB.prepare("SELECT id,stage FROM jobs WHERE trade_date=? AND provenance='official' ORDER BY created_at DESC,id LIMIT 1").bind(date).first<{id:string;stage:string}>();
 if(job&&['failed','resource_exceeded'].includes(job.stage))return {market:'TWSE',date,status:job.stage,steps:0,requiresOperator:true};
 if(!job){
  const digest=(await sha256('stock-lens-market-data-test:TWSE:official:'+date)).slice(0,32);
  const idempotencyKey=digest.replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/,'$1-$2-$3-$4-$5');
  const created=await createJob(env,{tradeDate:date,idempotencyKey},false);job={id:created.id,stage:created.stage};
 }
 const result=await stepJob(env,job.id,25);
 return {market:'TWSE',date,jobId:job.id,status:result.job.stage,steps:1,completeness:'partial'};
}
