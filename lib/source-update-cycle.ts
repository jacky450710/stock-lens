import {latestCompletedDate,validDate} from './data-integrity';
import {nextCalendarDate} from './data-update-policy';
const ID='source-native-cycle:v1';
const DATASETS=['price:TWSE','price:TPEx','institutional:TWSE','institutional:TPEx'];
const prefix=(dataset:string)=>(dataset.startsWith('price:')?'official-price-day:':'institutional-history:market:')+dataset.split(':')[1]+':';
const safe=(value:unknown)=>typeof value==='string'&&/^[A-Z][A-Z0-9_: -]{0,100}$/.test(value)?value:'SOURCE_UPDATE_FAILED';
const nextWeekday=(date:string)=>{while([0,6].includes(new Date(date+'T00:00:00Z').getUTCDay()))date=nextCalendarDate(date);return date;};
export function cycleView(c:any){return {protocol:'source-native-update-v1',pilotDate:c?.pilotDate||null,jobId:c?.jobId||null,status:c?.status||'not-started',candidateDate:c?.target||null,candidateIsNotPublication:true,checkedAt:c?.checkedAt||null,steps:c?.steps||0,continuation:'awaited-http-checkpoint',continuesAfterClose:false,nextStepAfterMs:600,datasets:(c?.entries||[]).map((e:any)=>({dataset:e.dataset,status:e.status,publishedDate:e.publishedDate||null,checkingDate:e.date,publication:e.publication||null,errorCode:e.errorCode||null,backfillRequired:!!e.backfillRequired})),autoRetry:false};}
/** Existing D1 metadata only. One lease owner and one bounded Writer step per HTTP request.
 * No waitUntil chain, timer, Cron, remote Worker, or implicit promise of execution after close. */
export async function nativeUpdateCycle(db:any,action:string,step:(body:{dataset:string;date:string;verifyOnly?:boolean})=>Promise<Response>,now=Date.now(),datasets:readonly string[]=DATASETS,pilotDate?:string){
 if(pilotDate&&(!validDate(pilotDate)||pilotDate>latestCompletedDate(new Date(now))||now-Date.parse(pilotDate+'T00:00:00+08:00')>14*86400000))throw Error('SOURCE_UPDATER_PILOT_DATE_INVALID');
 const cycleId=ID+(pilotDate?':pilot:'+pilotDate:'');
 const read=async()=>{const row=await db.prepare('SELECT payload FROM market_snapshot_jobs WHERE id=?').bind(cycleId).first();return row?JSON.parse(row.payload):null;};
 if(action==='status')return cycleView(await read());
 const lease=crypto.randomUUID(),claimed=await db.prepare("INSERT INTO market_snapshot_jobs (id,lease_until,payload) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET lease_until=excluded.lease_until,payload=json_set(market_snapshot_jobs.payload,'$.cycleLease',?) WHERE market_snapshot_jobs.lease_until<=? RETURNING payload").bind(cycleId,now+20000,JSON.stringify({cycleLease:lease}),lease,now).first();
 if(!claimed)return {...cycleView(await read()),status:'already-running'};
 let c=JSON.parse(claimed.payload);
 // A narrower host-controlled pilot never drives other market/provider jobs.
 if(c.entries)c.entries=c.entries.filter((e:any)=>datasets.includes(e.dataset));
 const save=async()=>{const result=await db.prepare("UPDATE market_snapshot_jobs SET lease_until=0,payload=? WHERE id=? AND json_extract(payload,'$.cycleLease')=?").bind(JSON.stringify(c),cycleId,lease).run();if(result.meta?.changes!==1)throw Error('SOURCE_UPDATER_CYCLE_LEASE_LOST');};
 try{
  // Global pacing across tabs/visitors. Never reset an in-flight update on force.
  if(c.lastStepAt&&now-c.lastStepAt<500)return {...cycleView(c),status:'paced'};
  const target=pilotDate||latestCompletedDate(new Date(now)),running=c.entries?.some((e:any)=>e.status==='pending');
  if(running&&(c.pilotDate||null)!==(pilotDate||null))throw Error('SOURCE_UPDATER_PILOT_CHECKPOINT_CONFLICT');
  if(!running&&(c.target!==target||(c.pilotDate||null)!==(pilotDate||null)||!c.entries||now-(c.checkedAt||0)>=(action==='force'?60000:600000))){
   const floor=new Date(now-14*86400000).toISOString().slice(0,10),entries=[];
   for(const dataset of datasets){
    const p=prefix(dataset),row=await db.prepare('SELECT key,data_date,updated_at FROM data_snapshots WHERE key>=? AND key<? AND data_date IS NOT NULL ORDER BY data_date DESC LIMIT 1').bind(p,p+'\uffff').first();
    const published=validDate(row?.data_date||'')&&row.data_date<=target?row.data_date:null;
    const wanted=published?nextCalendarDate(published):target,date=pilotDate||nextWeekday(wanted<floor?floor:wanted);
    entries.push({dataset,date,publishedDate:published,status:date>target&&!(action==='force'&&published===target)?'current':'pending',verifyOnly:action==='force'&&published===target,backfillRequired:!pilotDate&&wanted<floor,errorCode:null});
   }
   c={jobId:crypto.randomUUID(),cycleLease:lease,target,pilotDate:pilotDate||null,entries,checkedAt:now,lastStepAt:0,steps:0,cursor:0,status:'running'};
  }
  if(!c.entries){c.status='not-started';return cycleView(c);}
  let index=-1;for(let n=0;n<c.entries.length;n++){const i=((c.cursor||0)+n)%c.entries.length;if(c.entries[i].status==='pending'){index=i;break;}}
  if(index<0){c.status=c.entries.some((e:any)=>e.status==='failed'||e.backfillRequired)?'partial':'current';return cycleView(c);}
  const e=c.entries[index];if(e.verifyOnly)e.date=c.target;
  // Resume the same dataset/date across invocations; no source is refetched while a checkpoint exists.
  const response=await step({dataset:e.dataset,date:e.date,...(e.verifyOnly?{verifyOnly:true}:{})}),data:any=await response.json(),r=data.result;
  c.steps++;c.lastStepAt=now;c.cursor=(index+1)%c.entries.length;
  if(!response.ok||!r||['resource_exceeded','blocked_validation','blocked_dependency','retry','retry-scheduled'].includes(r.status)){
   e.status='failed';e.errorCode=safe(data.errorCode||r?.lastError||'SOURCE_UPDATE_FAILED');
  }else if(r.status==='complete'){
   // A candidate date is never presented as a published date merely because a clock says so.
   if(r.publication?.verified===true)e.publication=r.publication;
   if(validDate(r.effectiveTradeDate||'')&&r.effectiveTradeDate<=e.date)e.publishedDate=r.effectiveTradeDate;
   e.date=nextWeekday(nextCalendarDate(e.date));e.status=e.date>c.target?'current':'pending';
  }
  c.status=c.entries.some((entry:any)=>entry.status==='pending')?'running':c.entries.some((entry:any)=>entry.status==='failed'||entry.backfillRequired)?'partial':'current';
  return cycleView(c);
 }finally{await save();}
}
