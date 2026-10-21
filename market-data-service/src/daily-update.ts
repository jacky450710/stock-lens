import type {Env} from './types';
import {createJob,stepJob} from './jobs';
import {HttpError,sha256} from './format';
import {marketSession} from '../../lib/market-session';

/** Normal-update candidate: one current day, one bounded step per invocation.
 * This is independent TEST D1 only; never an authorization for Sites Writer.
 */
export async function dailyUpdateStep(env:Env,input:{date?:string;scheduled?:boolean}={}){
 if(env.SERVICE_ENABLED!=='1'||env.ALLOW_OFFICIAL_FETCH!=='1'||env.ALLOW_FIXTURES!=='0')throw new HttpError(503,'OFFICIAL_UPDATE_DISABLED');
 if(input.scheduled){
  if(env.DAILY_UPDATE_ENABLED!=='1')return {status:'disabled',steps:0};
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Taipei',weekday:'short',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
  const hour=Number(parts.find(p=>p.type==='hour')?.value),weekday=parts.find(p=>p.type==='weekday')?.value;
  if(['Sat','Sun'].includes(weekday||'')||hour<16||hour>=24)return {status:'outside-after-close-window',steps:0};
 }
 const session=marketSession();
 if(input.date&&input.date!==session.candidateDate)throw new HttpError(400,'HISTORICAL_REPLAY_DISABLED');
 if(!session.canCheckDaily&&(input.scheduled||session.reason!=='AFTER_CHECK_WINDOW'))return {market:'TWSE',date:session.candidateDate,status:'waiting-official-publication-window',reason:session.reason,steps:0};
 const date=session.candidateDate;
 const published=await env.MARKET_DB.prepare("SELECT version_id FROM publications WHERE trade_date=? AND provenance='official'").bind(date).first<{version_id:string}>();
 if(published)return {market:'TWSE',date,status:'published',generation:published.version_id,completeness:'partial',steps:0};
 let job=await env.MARKET_DB.prepare("SELECT id,stage,fetch_attempts,next_attempt_at FROM jobs WHERE trade_date=? AND provenance='official' ORDER BY created_at DESC,id LIMIT 1").bind(date).first<{id:string;stage:string;fetch_attempts?:number;next_attempt_at?:number}>();
 if(job&&['failed','resource_exceeded'].includes(job.stage))return {market:'TWSE',date,status:job.stage,steps:0,requiresOperator:true};
 if(job?.stage==='fetch'&&Number(job.next_attempt_at)>Math.floor(Date.now()/1000))return {market:'TWSE',date,status:'waiting-source-cooldown',reason:'NO_RETRY_BEFORE_DEADLINE',steps:0};
 if(!job){
  const digest=(await sha256('stock-lens-market-data-test:TWSE:official:'+date)).slice(0,32);
  const idempotencyKey=digest.replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/,'$1-$2-$3-$4-$5');
  const created=await createJob(env,{tradeDate:date,idempotencyKey},false);job={id:created.id,stage:created.stage};
 }
 const result=await stepJob(env,job.id,25,undefined,{attempts:16,baseSeconds:900,maxSeconds:900});
 return {market:'TWSE',date,jobId:job.id,status:result.job.stage,steps:1,completeness:'partial'};
}
