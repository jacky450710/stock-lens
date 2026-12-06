import {ownerUpdateMonitor} from './source-update-monitor';
// This module alone obtains raw hosting bindings; no raw binding escapes its request scope.
// @ts-expect-error Host supplies Workers bindings.
import {env as rawEnv} from 'cloudflare:workers';
import hosting from '../.openai/hosting.json';
import {withUpdateScope,type UpdateScope} from './source-update-context';
import {officialDay} from './official-daily';
import {institutionalSource} from './institutional-source';
import {normalizeTwseDay} from './institutional-market-history';
import {normalizeTpexDay} from './institutional-tpex-history';
import {assertDataset} from './dataset-validation';
import {readSnapshot} from './server-snapshot';
import {runUpdateStep} from './premium-data-update';
import {jsonUtf8} from './json-response';
import {validDate,latestCompletedDate} from './data-integrity';
import {nativeUpdateCycle,cycleView} from './source-update-cycle';
export const SOURCE_UPDATE_PATH='/internal/source-update-step';
export const SOURCE_UPDATE_ID='appgprj_6ac7d3e5dd448191a733e606cae4b7b2';
export const SOURCE_UPDATE_CLIENT='source-native-task-v1';
const allowed=['price:TWSE','price:TPEx','institutional:TWSE','institutional:TPEx'];
const error=(code:string,status=503,extra:Record<string,unknown>={})=>jsonUtf8({errorCode:code,writesEnabled:false,autoRetry:false,...extra},{status,headers:{'Cache-Control':'private, no-store'}});
export async function updaterMac(secret:string,text:string){const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return [...new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('source-native-updater-v1\n'+text)))].map(n=>n.toString(16).padStart(2,'0')).join('');}
export function updaterMessage(req:Request,body:string){return [SOURCE_UPDATE_ID,SOURCE_UPDATE_CLIENT,req.method,new URL(req.url).pathname,req.headers.get('X-Source-Update-Time'),req.headers.get('X-Source-Update-Nonce'),body].join('\n');}
function equal(a:string,b:string){if(a.length!==b.length)return false;let x=0;for(let i=0;i<a.length;i++)x|=a.charCodeAt(i)^b.charCodeAt(i);return x===0;}
export function recoveryReceipt(value:unknown,now=Date.now()){
 let p:any;try{p=JSON.parse(String(value));}catch{throw Error('SOURCE_UPDATER_RECOVERY_REQUIRED');}
 if(p.projectId!==SOURCE_UPDATE_ID||p.scope!=='source-market-data-v1'||p.consistency!=='all-writers-frozen'||p.restore!=='isolated-verified'||!/^sha256:[a-f0-9]{64}$/.test(p.cipherHash||'')||!/^sha256:[a-f0-9]{64}$/.test(p.schemaHash||'')||p.contentHash!==p.restoredContentHash||!/^sha256:[a-f0-9]{64}$/.test(p.contentHash||'')||!Number.isFinite(Date.parse(p.capturedAt))||Date.parse(p.capturedAt)>now||!Number.isFinite(Date.parse(p.expiresAt))||Date.parse(p.expiresAt)<=now||Date.parse(p.expiresAt)-Date.parse(p.capturedAt)>86400000)throw Error('SOURCE_UPDATER_RECOVERY_REQUIRED');
 return p;
}
function configuredPilotDate(vars:any){
 const date=vars.SOURCE_UPDATER_PILOT_DATE;
 if(date===undefined)return undefined;
 if(typeof date!=='string'||!validDate(date)||date>latestCompletedDate()||Date.now()-Date.parse(date+'T00:00:00+08:00')>14*86400000)throw Error('SOURCE_UPDATER_PILOT_DATE_INVALID');
 return date;
}
/** Receipt must be installed only from an actual backup/restore result, not a checkbox. */
export async function nativeSourceUpdate(request:Request,vars:any=rawEnv,run=runUpdateStep){
 const url=new URL(request.url);if(![SOURCE_UPDATE_PATH,'/api/data-refresh'].includes(url.pathname)||request.method!=='POST'||url.search)return error('SOURCE_UPDATER_REQUEST_REJECTED',405);
 if(hosting.project_id!==SOURCE_UPDATE_ID||vars.STOCK_LENS_MODE!=='unlocked'||vars.DATA_JOB_OWNER_PRIVATE!=='1'||vars.SOURCE_UPDATER_ENABLED!=='1')return error('SOURCE_UPDATER_DISABLED');
 if(request.headers.has('Origin')||request.headers.has('Cookie'))return error('SOURCE_UPDATER_BACKEND_ONLY',403);
 const secret=vars.SOURCE_UPDATER_SECRET;if(typeof secret!=='string'||secret.length<32||secret===vars.MARKET_READER_V2_SECRET||secret===vars.MARKET_REMOTE_READER_KEY||secret===vars.PREMIUM_DATA_SYNC_KEY)return error('SOURCE_UPDATER_CONFIGURATION_INVALID');
 const stamp=request.headers.get('X-Source-Update-Time')||'',nonce=request.headers.get('X-Source-Update-Nonce')||'',signature=request.headers.get('X-Source-Update-Signature')||'';
 if(request.headers.get('X-Source-Update-Client')!==SOURCE_UPDATE_CLIENT||!/^\d{13}$/.test(stamp)||Math.abs(Date.now()-Number(stamp))>30000||!/^[-a-zA-Z0-9]{16,80}$/.test(nonce)||!/^[a-f0-9]{64}$/.test(signature))return error('SOURCE_UPDATER_UNAUTHORIZED',403);
 if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||'')||Number(request.headers.get('content-length')||0)>512)return error('SOURCE_UPDATER_BODY_INVALID',400);
 let text='';const reader=request.body?.getReader();if(!reader)return error('SOURCE_UPDATER_BODY_INVALID',400);
 try{const decoder=new TextDecoder('utf-8',{fatal:true});let bytes=0;const deadline=performance.now()+2000;for(;;){let timer:ReturnType<typeof setTimeout>|undefined;let r:ReadableStreamReadResult<Uint8Array>;try{r=await Promise.race([reader.read(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('BODY_TIMEOUT')),Math.max(0,deadline-performance.now()));})]);}finally{clearTimeout(timer);} if(r.done)break;bytes+=r.value.byteLength;if(bytes>512)return error('SOURCE_UPDATER_BODY_INVALID',400);text+=decoder.decode(r.value,{stream:true});}text+=decoder.decode();}catch(e){return error(e instanceof Error&&e.message==='BODY_TIMEOUT'?'SOURCE_UPDATER_BODY_TIMEOUT':'SOURCE_UPDATER_BODY_INVALID',e instanceof Error&&e.message==='BODY_TIMEOUT'?408:400);}finally{await reader.cancel().catch(()=>{});}
 if(Math.abs(Date.now()-Number(stamp))>30000)return error('SOURCE_UPDATER_UNAUTHORIZED',403);
 if(!equal(signature,await updaterMac(secret,updaterMessage(request,text))))return error('SOURCE_UPDATER_UNAUTHORIZED',403);
 let body:any;try{body=JSON.parse(text);}catch{return error('SOURCE_UPDATER_BODY_INVALID',400);}
 if(!body||Object.keys(body).sort().join(',')!=='dataset,date'||!allowed.includes(body.dataset)||!validDate(body.date)||body.date>latestCompletedDate()||Date.now()-Date.parse(body.date+'T00:00:00+08:00')>14*86400000)return error('SOURCE_UPDATER_SCOPE_INVALID',400);
 let pilotDate:string|undefined;try{pilotDate=configuredPilotDate(vars);}catch{return error('SOURCE_UPDATER_PILOT_DATE_INVALID',400);}
 if(pilotDate&&(body.date!==pilotDate||!['price:TWSE','institutional:TWSE'].includes(body.dataset)))return error('SOURCE_UPDATER_PILOT_SCOPE_INVALID',400);
 try{recoveryReceipt(vars.SOURCE_UPDATER_RECOVERY_PROOF);}catch{return error('SOURCE_UPDATER_RECOVERY_REQUIRED');}
 if(!vars.DB)return error('SOURCE_UPDATER_DATABASE_UNAVAILABLE');
 // Durable nonce uniqueness uses an existing metadata table, never member records.
 let claimed:any;
 try{claimed=await vars.DB.prepare('INSERT OR IGNORE INTO market_snapshot_jobs (id,lease_until,payload) SELECT ?,?,? WHERE (SELECT COUNT(*) FROM market_snapshot_jobs WHERE id>=? AND id<? AND lease_until>?)<120').bind('source-updater-nonce:'+nonce,Date.now()+60000,'{}','source-updater-nonce:','source-updater-nonce:\uffff',Date.now()).run();}catch{return error('SOURCE_UPDATER_NONCE_STORE_UNAVAILABLE');}
 if(claimed.meta?.changes!==1){const prior=await vars.DB.prepare('SELECT id FROM market_snapshot_jobs WHERE id=?').bind('source-updater-nonce:'+nonce).first();return error(prior?'SOURCE_UPDATER_REPLAY_REJECTED':'SOURCE_UPDATER_RATE_LIMITED',prior?403:429);}
 return performNativeStep({...body,...(pilotDate?{pilotDate}:{})},vars,run);
}
async function performNativeStep(body:{dataset:string;date:string;verifyOnly?:boolean;pilotDate?:string},vars:any,run:any=runUpdateStep){
 const scope:UpdateScope={db:vars.DB,dataset:body.dataset,date:body.date,jobId:'premium-update-v24:'+body.dataset+(body.pilotDate?':pilot:'+body.pilotDate:''),started:performance.now(),sql:0,sqlMs:0,writes:0};
 try{const result=await withUpdateScope(scope,async()=>{
  if(body.verifyOnly){
   const market=body.dataset.endsWith('TWSE')?'TWSE':'TPEx',price=body.dataset.startsWith('price:'),label=market==='TWSE'?'上市':'上櫃';
   const key=(price?'official-price-day:':'institutional-history:market:')+market+':'+body.date,saved=(await readSnapshot<any>(key,true))?.data;
   if(!saved?.rows?.length)throw Error('SOURCE_UPDATER_VERIFY_SNAPSHOT_MISSING');
   const official=price?{rows:await officialDay(label,body.date,{persist:false,forceOfficial:true})}:market==='TWSE'?normalizeTwseDay(body.date,await institutionalSource(market,body.date)):normalizeTpexDay(body.date,await institutionalSource(market,body.date));
   if(price){for(const row of official.rows)assertDataset('rawPrice',[row],{market:label});}else assertDataset('institutional',official);
   const fields=price?['symbol','open','high','low','close','volume','turnoverValue']:['id','foreign','trust','dealer','total'];
   const canonical=(rows:any[])=>JSON.stringify(rows.map(row=>fields.map(k=>row[k]??null)).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
   if(canonical(official.rows)!==canonical(saved.rows))throw Error('SOURCE_UPDATER_OFFICIAL_REVISION_REVIEW_REQUIRED');
   return {status:'complete',effectiveTradeDate:body.date,officialRechecked:true,datasetWrites:0};
  }
  return run(body.dataset,body.date,{batchSize:25,resumeVerifiedCheckpoint:true,targetDate:body.date,...(body.pilotDate?{pilotDate:body.pilotDate}:{})});
 });return jsonUtf8({result,metrics:{wallMs:Math.round(performance.now()-scope.started),sqlStatements:scope.sql+2,sqlMs:Math.round(scope.sqlMs),marketRowsChanged:scope.writes,returnedRows:scope.returnedRows||0,maxRowsReturned:scope.maxRowsReturned||0,cpuMs:null,memoryBytes:null},autoRetry:false},{headers:{'Cache-Control':'private, no-store'}});}
 catch(e){return error(e instanceof Error&&/^SOURCE_UPDATER_[A-Z_]+$/.test(e.message)?e.message:'SOURCE_UPDATER_STEP_FAILED',503,{checkpointMayHaveAdvanced:scope.writes>0});}
 finally{console.info(JSON.stringify({event:'source_native_update_step',dataset:body.dataset,date:body.date,wallMs:Math.round(performance.now()-scope.started),sql:scope.sql+2,marketRowsChanged:scope.writes,returnedRows:scope.returnedRows||0,maxRowsReturned:scope.maxRowsReturned||0,cpuMs:null,memoryBytes:null}));await vars.DB.prepare('DELETE FROM market_snapshot_jobs WHERE id IN (SELECT id FROM market_snapshot_jobs WHERE id>=? AND id<? AND lease_until<? ORDER BY id LIMIT 25)').bind('source-updater-nonce:','source-updater-nonce:\uffff',Date.now()-60000).run().catch(()=>{});}
}

/** Only a platform-authenticated owner can drive foreground checkpoint requests.
 * Service transport access and Reader HMAC supply no browser update authority. */
export const SOURCE_BROWSER_UPDATE_PATH='/api/source-update';
export async function nativeBrowserUpdate(request:Request,vars:any=rawEnv,run:any=runUpdateStep){
 const url=new URL(request.url);
 if(url.pathname!==SOURCE_BROWSER_UPDATE_PATH||url.search||!['GET','POST'].includes(request.method))return error('SOURCE_UPDATER_REQUEST_REJECTED',405);
 if(hosting.project_id!==SOURCE_UPDATE_ID||vars.STOCK_LENS_MODE!=='unlocked'||vars.DATA_JOB_OWNER_PRIVATE!=='1'||request.method==='POST'&&vars.SOURCE_UPDATER_ENABLED!=='1')return error('SOURCE_UPDATER_DISABLED');
 let pilotDate:string|undefined;try{pilotDate=configuredPilotDate(vars);}catch{return error('SOURCE_UPDATER_PILOT_DATE_INVALID',400);}
 const owner=vars.SOURCE_UPDATER_OWNER_USER_ID;
 if(typeof owner!=='string'||!owner||request.headers.get('oai-authenticated-user-id')!==owner||request.headers.has('OAI-Sites-Authorization')||request.headers.has('X-Market-Reader-Signature'))return error('SOURCE_UPDATER_OWNER_REQUIRED',403);
 // Do not use Site/account owner IDs interchangeably: this must be the documented
 // Site-scoped browser identity, configured through a verified owner session.
 if(request.method==='POST'&&(request.headers.get('Origin')!==url.origin||request.headers.get('Sec-Fetch-Site')!=='same-origin'||request.headers.get('X-Stock-Lens-Update')!=='native-v1'||request.headers.get('Content-Type')!=='application/json'))return error('SOURCE_UPDATER_CSRF_REJECTED',403);
 if(request.method==='GET'){
  if(!vars.DB)return error('SOURCE_UPDATER_DATABASE_UNAVAILABLE');
  let recoveryStatus='VALID';try{recoveryReceipt(vars.SOURCE_UPDATER_RECOVERY_PROOF);}catch{recoveryStatus=vars.SOURCE_UPDATER_RECOVERY_PROOF?'INVALID_OR_EXPIRED':'MISSING';}
  try{let cycle:any;try{cycle=await nativeUpdateCycle(vars.DB,'status',async()=>{throw Error('READ_ONLY_STATUS');},Date.now(),['price:TWSE','institutional:TWSE'],pilotDate);}catch{cycle={...cycleView(null),status:'partial',errorCode:'SOURCE_UPDATER_CHECKPOINT_CORRUPT',errorClass:'CHECKPOINT_INVALID'};}return jsonUtf8(await ownerUpdateMonitor(vars.DB,cycle,vars.SOURCE_UPDATER_ENABLED==='1',recoveryStatus,pilotDate),{headers:{'Cache-Control':'private, no-store'}});}catch{return error('SOURCE_UPDATER_MONITOR_UNAVAILABLE');}
 }
 try{recoveryReceipt(vars.SOURCE_UPDATER_RECOVERY_PROOF);}catch{return error('SOURCE_UPDATER_RECOVERY_REQUIRED');}
 if(!vars.DB)return error('SOURCE_UPDATER_DATABASE_UNAVAILABLE');
 let action='status';
 if(request.method==='POST'){
  // Only fixed JSON literals; no client-selected SQL, dates, datasets or job IDs.
  const reader=request.body?.getReader();if(!reader)return error('SOURCE_UPDATER_BODY_INVALID',400);
  let raw='',bytes=0;const deadline=Date.now()+2000;
  try{for(;;){let timer:any;const r:any=await Promise.race([reader.read(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),Math.max(0,deadline-Date.now()));})]).finally(()=>clearTimeout(timer));if(r.done)break;bytes+=r.value.byteLength;if(bytes>64)throw Error('large');raw+=new TextDecoder().decode(r.value);}if(!['{"action":"check"}','{"action":"force"}','{"action":"continue"}'].includes(raw))throw Error('body');action=JSON.parse(raw).action;}catch{return error('SOURCE_UPDATER_BODY_INVALID',400);}finally{await reader.cancel().catch(()=>{});}
 }
 try{
  // First persistence pilot is TWSE-only. Do not re-probe blocked TPEx sources.
  const result=await nativeUpdateCycle(vars.DB,action,body=>performNativeStep({...body,...(pilotDate?{pilotDate}:{})},vars,run),Date.now(),['price:TWSE','institutional:TWSE'],pilotDate);
  return jsonUtf8(result,{headers:{'Cache-Control':'private, no-store'}});
 }catch(e){return error(e instanceof Error&&/^SOURCE_UPDATER_[A-Z_]+$/.test(e.message)?e.message:'SOURCE_UPDATER_CYCLE_FAILED');}
}
