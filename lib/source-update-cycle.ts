import {latestCompletedDate,validDate} from './data-integrity';
import {nextCalendarDate} from './data-update-policy';
import {nativePublicationVersions} from './native-publication';
import {NATIVE_BACKGROUND,updateErrorClass,validateNativeCheckpoint} from './source-update-health';
const ID='source-native-cycle:v1';
const DATASETS=['price:TWSE','price:TPEx','institutional:TWSE','institutional:TPEx'];
export const CYCLE_LIMITS={sessionsPerDataset:3,calendarDaysPerDataset:10,retryAttempts:3,minRetryMs:60000,maxRetryMs:86400000,rearmMs:60000};
const prefix=(dataset:string)=>(dataset.startsWith('price:')?'official-price-day:':'institutional-history:market:')+dataset.split(':')[1]+':';
const safe=(value:unknown)=>typeof value==='string'&&/^(?:SOURCE_|WRITER_|NATIVE_|OFFICIAL_|INSTITUTIONAL_|PRICE_|UPDATE_|HTTP_|TPEX_|TWSE_)[A-Z0-9_]{1,100}$/.test(value)?value:'SOURCE_UPDATE_FAILED';
const nextWeekday=(date:string)=>{while([0,6].includes(new Date(date+'T00:00:00Z').getUTCDay()))date=nextCalendarDate(date);return date;};
function status(c:any){if(c.entries.some((e:any)=>e.status==='pending'))return 'running';if(c.entries.some((e:any)=>e.status==='waiting'))return 'waiting';if(c.entries.some((e:any)=>e.status==='bounded'))return 'bounded';return c.entries.some((e:any)=>e.status==='failed'||e.status==='stopped')?'partial':'current';}
export function cycleView(c:any){return {protocol:'source-native-update-v1',pilotDate:c?.pilotDate||null,jobId:c?.jobId||null,status:c?.status||'not-started',candidateDate:c?.target||null,candidateIsNotPublication:true,checkedAt:c?.checkedAt||null,steps:c?.steps||0,continuation:'awaited-http-checkpoint',continuesAfterClose:false,nextStepAfterMs:600,limits:CYCLE_LIMITS,background:NATIVE_BACKGROUND,datasets:(c?.entries||[]).map((e:any)=>({dataset:e.dataset,status:e.status,publishedDate:e.publishedDate||null,checkingDate:e.date,publication:e.publication||null,errorCode:e.errorCode||null,errorClass:e.errorClass||null,nextRetryAt:e.nextRetryAt||null,waitingForOfficial:e.errorClass==='OFFICIAL_PENDING',safetyStopped:['RESOURCE_LIMIT','CHECKPOINT_INVALID','SAFETY_STOP','VALIDATION_REJECTED'].includes(e.errorClass),sessionsThisWindow:e.sessions||0,calendarDaysThisWindow:e.calendarDays||0,historyStartUnknown:!!e.historyStartUnknown,backfillRequired:!!e.backfillRequired})),autoRetry:false};}
/** One authenticated, awaited step. Durable state never implies a background executor. */
export async function nativeUpdateCycle(db:any,action:string,step:(body:{dataset:string;date:string;verifyOnly?:boolean})=>Promise<Response>,now=Date.now(),datasets:readonly string[]=DATASETS,pilotDate?:string){
 if(pilotDate&&(!validDate(pilotDate)||pilotDate>latestCompletedDate(new Date(now))||now-Date.parse(pilotDate+'T00:00:00+08:00')>14*86400000))throw Error('SOURCE_UPDATER_PILOT_DATE_INVALID');
 const cycleId=ID+(pilotDate?':pilot:'+pilotDate:'');
 const read=async()=>{const row=await db.prepare('SELECT payload FROM market_snapshot_jobs WHERE id=?').bind(cycleId).first();return row?JSON.parse(row.payload):null;};
 if(action==='status')return cycleView(await read());
 const lease=crypto.randomUUID(),claimed=await db.prepare("INSERT INTO market_snapshot_jobs (id,lease_until,payload) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET lease_until=excluded.lease_until,payload=json_set(market_snapshot_jobs.payload,'$.cycleLease',?) WHERE market_snapshot_jobs.lease_until<=? RETURNING payload").bind(cycleId,now+20000,JSON.stringify({cycleLease:lease}),lease,now).first();
 if(!claimed)return {...cycleView(await read()),status:'already-running'};
 let c=JSON.parse(claimed.payload);
 if(c.entries)c.entries=c.entries.filter((e:any)=>datasets.includes(e.dataset));
 const save=async()=>{const result=await db.prepare("UPDATE market_snapshot_jobs SET lease_until=0,payload=? WHERE id=? AND json_extract(payload,'$.cycleLease')=?").bind(JSON.stringify(c),cycleId,lease).run();if(result.meta?.changes!==1)throw Error('SOURCE_UPDATER_CYCLE_LEASE_LOST');};
 try{
  if(c.lastStepAt&&now-c.lastStepAt<500)return {...cycleView(c),status:'paced'};
  const target=pilotDate||latestCompletedDate(new Date(now)),running=c.entries?.some((e:any)=>e.status==='pending'||e.status==='waiting'||e.status==='bounded');
  if(running&&(c.pilotDate||null)!==(pilotDate||null))throw Error('SOURCE_UPDATER_PILOT_CHECKPOINT_CONFLICT');
  if(!running&&(c.target!==target||(c.pilotDate||null)!==(pilotDate||null)||!c.entries||now-(c.checkedAt||0)>=(action==='force'?60000:600000))){
   const entries=[];
   for(const dataset of datasets){
    const p=prefix(dataset),head=dataset.endsWith('TWSE')?(await nativePublicationVersions(dataset as any))[0]:null;
    const row=head?{data_date:head.tradeDate}:await db.prepare('SELECT key,data_date,updated_at FROM data_snapshots WHERE key>=? AND key<? AND data_date IS NOT NULL ORDER BY data_date DESC LIMIT 1').bind(p,p+'\uffff').first();
    const retainedDate=validDate(row?.data_date||'')&&row.data_date<=target?row.data_date:null;
    // A legacy date index is a candidate to revalidate, not proof of a new head.
    const published=head||!dataset.endsWith('TWSE')?retainedDate:null;
    const jobKey='premium-update-v24:'+dataset+(pilotDate?':pilot:'+pilotDate:''),job=await db.prepare('SELECT payload FROM market_snapshot_jobs WHERE id=?').bind(jobKey).first();let checkpoint:any=null,errorClass:string|null=null;
    if(job){try{checkpoint=JSON.parse(job.payload);validateNativeCheckpoint(checkpoint,jobKey);if(['resource_exceeded','blocked_validation','blocked_dependency'].includes(checkpoint.status))errorClass=updateErrorClass(checkpoint.lastError||checkpoint.status);}catch{errorClass='CHECKPOINT_INVALID';}}
    // Never skip an old unfinished cursor just because a newer pilot head exists.
    const resume=!pilotDate&&checkpoint?.status!=='complete'&&validDate(checkpoint?.cursor||'')?checkpoint.cursor:null;
    const wanted=resume||(published?nextCalendarDate(published):retainedDate||target),date=pilotDate||nextWeekday(wanted);
    const waiting=!errorClass&&checkpoint?.nextRetryAt>now,waitingClass=waiting?updateErrorClass(checkpoint.lastError):null;
    entries.push({dataset,date,publishedDate:published,publication:head||null,status:errorClass?'stopped':waiting?'waiting':date>target&&!(action==='force'&&published===target)?'current':'pending',verifyOnly:action==='force'&&published===target&&!resume,errorClass:errorClass||waitingClass,errorCode:errorClass?'SOURCE_UPDATER_CHECKPOINT_REVIEW_REQUIRED':waiting?safe(checkpoint.lastError):null,nextRetryAt:waiting?checkpoint.nextRetryAt:null,attempts:checkpoint?.attempts||0,sessions:0,calendarDays:0,historyStartUnknown:!published&&!resume,backfillRequired:date<target});
   }
   c={jobId:crypto.randomUUID(),cycleLease:lease,target,pilotDate:pilotDate||null,entries,checkedAt:now,windowStartedAt:now,lastStepAt:0,steps:0,cursor:0,status:'running'};
  }
  if(!c.entries){c.status='not-started';return cycleView(c);}
  // A pending disclosure in one dataset must not freeze another dataset on
  // yesterday's target. Completed datasets get their own fresh daily budget.
  if(!pilotDate&&target>c.target){c.target=target;for(const e of c.entries){if(e.status==='current'&&e.date<=target){e.status='pending';e.sessions=0;e.calendarDays=0;}}}
  const rearm=action!=='continue'&&now-(c.windowStartedAt||c.checkedAt)>=CYCLE_LIMITS.rearmMs;let rearmed=false;
  for(const e of c.entries){
   if(e.status==='waiting'&&e.nextRetryAt<=now){e.status='pending';}
   if(e.status==='bounded'&&rearm){e.status='pending';e.sessions=0;e.calendarDays=0;rearmed=true;}
  }
  if(rearmed)c.windowStartedAt=now;
  let index=-1;for(let n=0;n<c.entries.length;n++){const i=((c.cursor||0)+n)%c.entries.length;if(c.entries[i].status==='pending'){index=i;break;}}
  if(index<0){c.status=status(c);return cycleView(c);}
  const e=c.entries[index];if(e.verifyOnly)e.date=c.target;
  let response:Response,data:any,r:any;
  try{response=await step({dataset:e.dataset,date:e.date,...(e.verifyOnly?{verifyOnly:true}:{})});data=await response.json();r=data.result;}catch(err){response=new Response(null,{status:503});data={errorCode:err instanceof Error?err.message:'SOURCE_UPDATE_FAILED'};}
  c.steps++;c.lastStepAt=now;c.cursor=(index+1)%c.entries.length;
  if(!response.ok||!r||['resource_exceeded','blocked_validation','blocked_dependency','retry','retry-scheduled'].includes(r.status)){
   const reason=data.errorCode||r?.lastError||'SOURCE_UPDATE_FAILED';e.errorCode=safe(reason);e.errorClass=updateErrorClass(reason);e.attempts=(e.attempts||0)+1;
   if(['OFFICIAL_PENDING','SOURCE_TIMEOUT','SOURCE_TEMPORARY'].includes(e.errorClass)&&!(e.attempts>=CYCLE_LIMITS.retryAttempts&&e.errorClass!=='OFFICIAL_PENDING')){
    e.status='waiting';e.nextRetryAt=Math.max(r?.nextRetryAt||0,now+(e.attempts>=3?86400000:60000*2**(e.attempts-1)));e.waitingSince=e.waitingSince||now;
   }else e.status='stopped';
  }else if(r.status==='complete'){
   const closed=r.lastResult?.status==='closed';
   if(!closed&&!r.officialRechecked&&!(r.publication?.verified===true&&r.publication.tradeDate===e.date)){e.status='stopped';e.errorClass='CHECKPOINT_INVALID';e.errorCode='SOURCE_UPDATER_PUBLICATION_MISSING';}
   else{
    if(!closed){if(r.publication?.verified===true)e.publication=r.publication;if(validDate(r.effectiveTradeDate||'')&&r.effectiveTradeDate<=e.date)e.publishedDate=[e.publishedDate,r.effectiveTradeDate].filter(Boolean).sort().at(-1);e.sessions=(e.sessions||0)+1;}
    const next=nextWeekday(nextCalendarDate(e.date));e.calendarDays=(e.calendarDays||0)+Math.max(1,(Date.parse(next)-Date.parse(e.date))/86400000);e.date=next;e.verifyOnly=false;e.attempts=0;e.errorCode=null;e.errorClass=null;e.nextRetryAt=null;
    e.backfillRequired=e.date<=c.target;e.status=e.date>c.target?'current':e.sessions>=CYCLE_LIMITS.sessionsPerDataset||e.calendarDays>=CYCLE_LIMITS.calendarDaysPerDataset?'bounded':'pending';
   }
  }
  c.status=status(c);return cycleView(c);
 }finally{await save();}
}
