// This module alone obtains raw hosting bindings; no raw binding escapes its request scope.
// @ts-expect-error Host supplies Workers bindings.
import {env as rawEnv} from 'cloudflare:workers';
import hosting from '../.openai/hosting.json';
import {withUpdateScope,type UpdateScope} from './source-update-context';
import {runUpdateStep} from './premium-data-update';
import {jsonUtf8} from './json-response';
import {validDate,latestCompletedDate} from './data-integrity';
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
 try{recoveryReceipt(vars.SOURCE_UPDATER_RECOVERY_PROOF);}catch{return error('SOURCE_UPDATER_RECOVERY_REQUIRED');}
 if(!vars.DB)return error('SOURCE_UPDATER_DATABASE_UNAVAILABLE');
 // Durable nonce uniqueness uses an existing metadata table, never member records.
 let claimed:any;
 try{claimed=await vars.DB.prepare('INSERT OR IGNORE INTO market_snapshot_jobs (id,lease_until,payload) SELECT ?,?,? WHERE (SELECT COUNT(*) FROM market_snapshot_jobs WHERE id>=? AND id<? AND lease_until>?)<120').bind('source-updater-nonce:'+nonce,Date.now()+60000,'{}','source-updater-nonce:','source-updater-nonce:\uffff',Date.now()).run();}catch{return error('SOURCE_UPDATER_NONCE_STORE_UNAVAILABLE');}
 if(claimed.meta?.changes!==1){const prior=await vars.DB.prepare('SELECT id FROM market_snapshot_jobs WHERE id=?').bind('source-updater-nonce:'+nonce).first();return error(prior?'SOURCE_UPDATER_REPLAY_REJECTED':'SOURCE_UPDATER_RATE_LIMITED',prior?403:429);}
 const scope:UpdateScope={db:vars.DB,dataset:body.dataset,date:body.date,jobId:'premium-update-v24:'+body.dataset,started:performance.now(),sql:0,sqlMs:0,writes:0};
 try{const result=await withUpdateScope(scope,()=>run(body.dataset,body.date,{batchSize:25,resumeVerifiedCheckpoint:true,targetDate:body.date}));return jsonUtf8({result,metrics:{wallMs:Math.round(performance.now()-scope.started),sqlStatements:scope.sql+2,sqlMs:Math.round(scope.sqlMs),marketRowsChanged:scope.writes,returnedRows:scope.returnedRows||0,maxRowsReturned:scope.maxRowsReturned||0,cpuMs:null,memoryBytes:null},autoRetry:false},{headers:{'Cache-Control':'private, no-store'}});}
 catch(e){return error(e instanceof Error&&/^SOURCE_UPDATER_[A-Z_]+$/.test(e.message)?e.message:'SOURCE_UPDATER_STEP_FAILED',503,{checkpointMayHaveAdvanced:scope.writes>0});}
 finally{console.info(JSON.stringify({event:'source_native_update_step',dataset:body.dataset,date:body.date,wallMs:Math.round(performance.now()-scope.started),sql:scope.sql+2,marketRowsChanged:scope.writes,returnedRows:scope.returnedRows||0,maxRowsReturned:scope.maxRowsReturned||0,cpuMs:null,memoryBytes:null}));await vars.DB.prepare('DELETE FROM market_snapshot_jobs WHERE id IN (SELECT id FROM market_snapshot_jobs WHERE id>=? AND id<? AND lease_until<? ORDER BY id LIMIT 25)').bind('source-updater-nonce:','source-updater-nonce:\uffff',Date.now()-60000).run().catch(()=>{});}
}
