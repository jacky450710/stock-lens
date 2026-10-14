import {resourceExceeded} from './premium-batch-writer';
import {ETF_ADAPTER_VERSION} from './etf-issuers';
import {ETF_PRIORITY_CODES,isHotEtf,HOT_ETF_CONFIG} from './etf-production-universe';
import {readEtf} from './etf-holdings';
import {env} from 'cloudflare:workers';
import {bootstrapUniverse,readUniverse,refreshUniverse} from './etf-universe';
import {refreshFund} from './etf-holdings';
import {ETF_BACKFILL_CONFIG,nextEtfRetry} from './etf-retry-policy';
export {ETF_BACKFILL_CONFIG,nextEtfRetry} from './etf-retry-policy';
export async function backfillDiagnostics(){
 const db=(env as any).DB as D1Database|undefined;if(!db)throw Error('ETF_JOB_DB_UNAVAILABLE');
 await readEtf('passive');
 const [pool,exclusions]=await Promise.all([db.prepare('SELECT * FROM production_etf_universe ORDER BY kind,etf_code').all<any>(),db.prepare('SELECT * FROM etf_pool_exclusions ORDER BY etf_code').all<any>()]);
 const [sources,queue,job]=await Promise.all([db.prepare('SELECT payload,next_retry FROM etf_source_status ORDER BY etf_code').all<any>(),db.prepare("SELECT etf_code,target_date,attempts,next_retry,last_reason,status FROM etf_retry_queue WHERE status!='complete' ORDER BY next_retry,etf_code").all<any>(),db.prepare("SELECT payload,lease_until FROM etf_backfill_jobs WHERE id='evening'").first<any>()]);
 return {productionUniverse:pool.results||[],excluded:exclusions.results||[],sources:(sources.results||[]).map((x:any)=>({...JSON.parse(x.payload),nextRetry:x.next_retry})),retryQueue:queue.results||[],lastJob:job?JSON.parse(job.payload):null};
}
export function etfTargetStatus(health:any,targetDate:string){
 const pairComplete=health?.completeness==='complete'&&!health?.reason&&!!health?.previousCount;
 const complete=pairComplete&&health?.lastSuccessfulDate===targetDate;
 return {complete,reason:complete?null:pairComplete?'ETF_CURRENT_EFFECTIVE_DATE_BEFORE_TARGET':health?.reason||'ETF_PREVIOUS_FULL_REPORT_MISSING'};
}
export async function runEtfBackfill(force=false,previousOnly=false,limits?:{batchSize:number;concurrency:number}){
 const db=(env as any).DB as D1Database|undefined;if(!db)throw Error('ETF_JOB_DB_UNAVAILABLE');const now=Date.now(),token=crypto.randomUUID();
 const lease=await db.prepare("INSERT INTO etf_backfill_jobs (id,lease_token,lease_until,payload) VALUES ('evening',?,?,?) ON CONFLICT(id) DO UPDATE SET lease_token=excluded.lease_token,lease_until=excluded.lease_until WHERE etf_backfill_jobs.lease_until<=? RETURNING lease_token").bind(token,now+ETF_BACKFILL_CONFIG.leaseMs,'{}',now).first<any>();
 if(lease?.lease_token!==token)return {status:'already-running',processed:0};
 try{
  const versionId='adapter-version:'+ETF_ADAPTER_VERSION;const initialized=await db.prepare('INSERT OR IGNORE INTO etf_backfill_jobs (id,lease_token,lease_until,payload) VALUES (?,?,0,?)').bind(versionId,'','{}').run();if(initialized.meta.changes){force=true;await db.prepare(`UPDATE etf_retry_queue SET next_retry=?,attempts=0,status='pending' WHERE etf_code IN (${ETF_PRIORITY_CODES.map(()=>'?').join(',')}) AND NOT EXISTS(SELECT 1 FROM production_etf_universe p WHERE p.etf_code=etf_retry_queue.etf_code AND p.pair_status='complete')`).bind(new Date().toISOString(),...ETF_PRIORITY_CODES).run();}
  await bootstrapUniverse();const masters=(await readUniverse()).filter(f=>isHotEtf(f.etfCode)),targetDate=new Date(now).toLocaleDateString('sv-SE',{timeZone:ETF_BACKFILL_CONFIG.timezone}),startedAt=new Date(now).toISOString();
  for(let i=0;i<masters.length;i+=20)await db.batch(masters.slice(i,i+20).flatMap(f=>[
   db.prepare('INSERT INTO etf_master (etf_code,etf_name,issuer,kind,listed_market,category,benchmark,strategy,status,source,fetched_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(etf_code) DO UPDATE SET etf_name=excluded.etf_name,issuer=excluded.issuer,kind=excluded.kind,status=excluded.status,source=excluded.source,fetched_at=excluded.fetched_at').bind(f.etfCode,f.etfName,f.issuer,f.kind,f.listedMarket,f.category,f.benchmark,f.strategy,f.status,f.source,f.fetchedAt),
   db.prepare("INSERT INTO etf_retry_queue (etf_code,target_date,attempts,next_retry,last_reason,status,updated_at) VALUES (?,?,0,?,NULL,'pending',?) ON CONFLICT(etf_code) DO UPDATE SET target_date=excluded.target_date,attempts=0,next_retry=excluded.next_retry,status='pending',updated_at=excluded.updated_at WHERE etf_retry_queue.target_date<excluded.target_date").bind(f.etfCode,targetDate,startedAt,startedAt)
  ]));
  if(previousOnly)await db.prepare("UPDATE etf_retry_queue SET status='complete',next_retry=NULL,last_reason=NULL WHERE EXISTS(SELECT 1 FROM production_etf_universe p WHERE p.etf_code=etf_retry_queue.etf_code AND p.pair_status='complete')").run();
  const due=await db.prepare(`SELECT q.etf_code FROM etf_retry_queue q JOIN etf_master m USING(etf_code) WHERE q.etf_code IN (${ETF_PRIORITY_CODES.map(()=>'?').join(',')}) AND (?=0 OR NOT EXISTS(SELECT 1 FROM production_etf_universe p WHERE p.etf_code=q.etf_code AND p.pair_status='complete')) AND (? OR (q.status!='complete' AND q.next_retry<=?)) ORDER BY q.attempts,CASE WHEN ? THEN CASE q.etf_code WHEN '0050' THEN 0 WHEN '0056' THEN 1 WHEN '00713' THEN 2 WHEN '00929' THEN 3 ELSE 4 END ELSE 4 END,CASE q.etf_code WHEN '00982A' THEN 0 WHEN '00919' THEN 1 ELSE 2 END,CASE WHEN m.kind='active' THEN 0 ELSE 1 END,q.etf_code LIMIT ?`).bind(...ETF_PRIORITY_CODES,previousOnly?1:0,force?1:0,startedAt,previousOnly?1:0,limits?.batchSize??(previousOnly?HOT_ETF_CONFIG.previousBootstrapBatchSize:HOT_ETF_CONFIG.bootstrapBatchSize)).all<any>();
  const pending=(due.results||[]).map((x:any)=>masters.find(f=>f.etfCode===x.etf_code)).filter(Boolean),results:any[]=[];
  let index=0;await Promise.all(Array.from({length:Math.min(limits?.concurrency??ETF_BACKFILL_CONFIG.concurrency,pending.length)},async()=>{while(index<pending.length){const f=pending[index++]!;try{const health=await refreshFund(f,true);if(health?.status==='already-running'){results.push({etfCode:f.etfCode,status:'already-running'});continue}if(resourceExceeded(health?.reason))throw Error('RESOURCE_EXCEEDED_ETF_SOURCE');const {complete,reason}=etfTargetStatus(health,targetDate),finished=new Date().toISOString(),next=complete?null:nextEtfRetry();
   await db.batch([db.prepare("UPDATE etf_retry_queue SET next_retry=?,last_reason=?,status=?,updated_at=? WHERE etf_code=?").bind(next,reason,complete?'complete':'retry',finished,f.etfCode),db.prepare('UPDATE etf_source_status SET next_retry=? WHERE etf_code=?').bind(next,f.etfCode)]);results.push({etfCode:f.etfCode,currentCount:health?.currentCount??null,previousCount:health?.previousCount??null,currentDate:health?.lastSuccessfulDate||null,status:complete?'complete':'retry',reason,nextRetry:next});
  }catch(e){const reason=e instanceof Error?e.message:'ETF_JOB_FAILURE';if(resourceExceeded(e)){await db.prepare("UPDATE etf_retry_queue SET status='resource_exceeded',next_retry=NULL,last_reason=?,updated_at=? WHERE etf_code=?").bind(reason,new Date().toISOString(),f.etfCode).run();throw e;}const next=nextEtfRetry();await db.prepare("UPDATE etf_retry_queue SET attempts=attempts+1,next_retry=?,last_reason=?,status='retry',updated_at=? WHERE etf_code=?").bind(next,reason,new Date().toISOString(),f.etfCode).run();results.push({etfCode:f.etfCode,status:'retry',reason,nextRetry:next})}}}));
  const hotPlaceholders=ETF_PRIORITY_CODES.map(()=>'?').join(',');const remaining=await db.prepare(`SELECT COUNT(*) AS n FROM etf_retry_queue WHERE etf_code IN (${hotPlaceholders}) AND status!='complete' AND next_retry<=?`).bind(...ETF_PRIORITY_CODES,new Date().toISOString()).first<any>(),queued=await db.prepare(`SELECT COUNT(*) AS n FROM etf_retry_queue WHERE etf_code IN (${hotPlaceholders}) AND status!='complete'`).bind(...ETF_PRIORITY_CODES).first<any>();
  await readEtf('passive');
  const output={status:'completed-batch',targetDate,startedAt,completedAt:new Date().toISOString(),processed:results.length,remainingDue:remaining?.n||0,retryQueueCount:queued?.n||0,results};
  await db.prepare("UPDATE etf_backfill_jobs SET payload=? WHERE id='evening' AND lease_token=?").bind(JSON.stringify(output),token).run();return output;
 }finally{await db.prepare("UPDATE etf_backfill_jobs SET lease_until=0 WHERE id='evening' AND lease_token=?").bind(token).run()}
}
export async function ensureHotEtfBackfill(){
 if((env as any).ETF_JOB_OWNER_PRIVATE!=='1')return;
 const db=(env as any).DB as D1Database|undefined;if(!db)return;
 const previous=await db.prepare("SELECT payload FROM etf_backfill_jobs WHERE id='evening'").first<any>();
 let last=0;try{last=Date.parse(JSON.parse(previous?.payload||'{}').completedAt||'')}catch{}
 if(Number.isFinite(last)&&Date.now()-last<HOT_ETF_CONFIG.bootstrapCooldownMs)return;
 return runEtfBackfill(false,HOT_ETF_CONFIG.previousOnlyBootstrap);
}
export async function etfJobResponse(request:Request){
 // These shared-public-market writers rely on the verified owner-private Sites dispatch boundary.
 // They never access member data. Deployment must not enable this flag on a public Site.
 if((env as any).ETF_JOB_OWNER_PRIVATE!=='1')return Response.json({error:'ETF_JOB_ACCESS_NOT_CONFIGURED'},{status:403});
 const suppliedEmail=request.headers.get('oai-authenticated-user-email'),owner=(env as any).ETF_JOB_OWNER_EMAIL;
 if(suppliedEmail&&(!owner||suppliedEmail.toLowerCase()!==String(owner).toLowerCase()))return Response.json({error:'ETF_JOB_OWNER_ONLY'},{status:403});
 const origin=request.headers.get('Origin');if(origin&&origin!==new URL(request.url).origin)return Response.json({error:'ETF_JOB_ORIGIN_DENIED'},{status:403});
 if(request.method!=='POST')return Response.json({error:'METHOD_NOT_ALLOWED'},{status:405});
 if(Number(request.headers.get('content-length')||0)>8192)return new Response('Too large',{status:413});
 let body:any;try{body=await request.json()}catch{return Response.json({error:'INVALID_JSON'},{status:400})}
 if(new URL(request.url).pathname!=='/mcp'){
  if(!['backfill','diagnostics'].includes(body.action))return Response.json({error:'UNKNOWN_ACTION'},{status:400});
  return Response.json(body.action==='diagnostics'?await backfillDiagnostics():await runEtfBackfill(false,HOT_ETF_CONFIG.previousOnlyBootstrap),{headers:{'Cache-Control':'no-store'}});
 }
 if(body.method==='notifications/initialized')return new Response(null,{status:202});
 const respond=(result:any)=>Response.json({jsonrpc:'2.0',id:body.id??null,result},{headers:{'Cache-Control':'no-store'}});
 if(body.method==='initialize')return respond({protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'Stock Lens ETF backfill',version:'2'}});
 if(body.method==='tools/list')return respond({tools:[{name:'etf_backfill',description:'Refresh a bounded batch of the shared ETF universe into the owner-private Site D1. Repeat until remainingDue is zero. Does not access member data.',inputSchema:{type:'object',properties:{},additionalProperties:false}},{name:'etf_diagnostics',description:'Read per-ETF source stages, trusted current/previous counts and retry queue.',inputSchema:{type:'object',properties:{},additionalProperties:false}}]});
 if(body.method==='tools/call'){
  const name=body.params?.name;if(!['etf_backfill','etf_diagnostics'].includes(name))return Response.json({jsonrpc:'2.0',id:body.id,error:{code:-32602,message:'UNKNOWN_TOOL'}},{status:400});
  try{return respond({content:[{type:'text',text:JSON.stringify(name==='etf_backfill'?await runEtfBackfill(false,HOT_ETF_CONFIG.previousOnlyBootstrap):await backfillDiagnostics())}]})}catch(e){return respond({isError:true,content:[{type:'text',text:e instanceof Error?e.message:'ETF_JOB_FAILURE'}]})}
 }
 return Response.json({jsonrpc:'2.0',id:body.id,error:{code:-32601,message:'METHOD_NOT_FOUND'}},{status:400});
}
