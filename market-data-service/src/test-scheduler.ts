import type {Env} from './types';
import {stepJob} from './jobs';

// Test-only queue drain. One event = at most ONE existing job step. Never creates
// dates/jobs, performs historical replay or retries within the event.
export async function testScheduleTick(env:Env){
  if(env.SERVICE_ENABLED!=='1'||env.TEST_SCHEDULE_ENABLED!=='1'||env.ALLOW_FIXTURES!=='0'||env.ALLOW_OFFICIAL_FETCH!=='1'||!/^\d{10}$/.test(env.TEST_SCHEDULE_UNTIL||'')||Number(env.TEST_SCHEDULE_UNTIL)<=Date.now()/1000)return {status:'disabled',steps:0};
  const job=await env.MARKET_DB.prepare("SELECT id FROM jobs WHERE provenance='official' AND stage IN ('fetch','write','verify','publish') AND lease_until<=unixepoch() AND next_attempt_at<=unixepoch() ORDER BY trade_date DESC,id LIMIT 1").first<{id:string}>();
  if(!job)return {status:'idle',steps:0};
  const result=await stepJob(env,job.id,25);
  return {status:result.job.stage,steps:1,jobId:job.id};
}
