import {env} from 'cloudflare:workers';
import hosting from '../.openai/hosting.json';
import {readSnapshot} from './server-snapshot';
import {updateStatus} from './premium-data-update';
import {assertSnapshotIntegrity} from './data-integrity';
import {assertPublication} from './publication-gate';
import {beginRowWrite,stepRowWrite,checksum,WRITER_CONFIG,boundedText} from './premium-batch-writer';
import {DIAGNOSTICS,validOperationId,diagnosticError,diagnosticSignature,diagnosticResponse} from './writer-diagnostics-protocol';

const lockId='premium-smoke-v25c:lock';
const db=()=>{if(hosting.project_id!==DIAGNOSTICS.sourceId||(env as any).PREMIUM_DATA_UPSTREAM)throw Error('DIAGNOSTIC_SOURCE_ONLY');return (env as any).DB as D1Database;};
const row=async(id:string)=>db().prepare('SELECT payload,lease_until FROM market_snapshot_jobs WHERE id=?').bind(id).first<any>();
const parse=(r:any)=>r?JSON.parse(r.payload):null;
function backupPolicy(){
 try{const b=JSON.parse((env as any).PREMIUM_WRITER_SMOKE_BACKUP||'null'),now=Date.now();if(b?.projectId===DIAGNOSTICS.sourceId&&b.approved===true&&typeof b.backupId==='string'&&b.backupId.length>=8&&Number.isFinite(Date.parse(b.createdAt))&&Date.parse(b.createdAt)<=now&&now-Date.parse(b.createdAt)<=86400000&&Date.parse(b.expiresAt)>now&&Date.parse(b.expiresAt)-Date.parse(b.createdAt)<=86400000&&b.rollback==='isolated-unpublished-only')return b;}catch{}return null;
}
async function sample(){
 const key=(await db().prepare("SELECT key FROM data_snapshots WHERE key LIKE 'official-price-day:TWSE:%' ORDER BY data_date DESC,key LIMIT 1").first<any>())?.key;
 if(!key)throw Error('TRUSTED_SAMPLE_MISSING');const s=await readSnapshot<any>(key,true);
 if(!s?.dataDate||s.data.tradeDate!==s.dataDate||s.data.completeness!=='complete'||!Array.isArray(s.data.rows)||s.data.rows.length<5||s.data.rows.length>WRITER_CONFIG.maxRows)throw Error('TRUSTED_SAMPLE_INCOMPLETE');
 const rows=s.data.rows.slice(0,5);if(rows.some((r:any)=>!r.previousTradeDate||!(r.previousClose>0)||!/(TWSE|TPEx|TPEX)/i.test(r.source||s.data.source||'')))throw Error('TRUSTED_SAMPLE_REFERENCE_MISSING');
 const data={market:s.data.market,source:s.data.source,tradeDate:s.dataDate,completeness:'complete',rows};
 assertSnapshotIntegrity(key,data,s.dataDate,null);assertPublication(key,data,s.dataDate,null);
 return {key,s,data,pointerChecksum:await checksum(s.generation+':'+s.updatedAt)};
}
function publicProof(state:any){if(!state)return null;return {operationId:state.operationId,status:state.status,stage:state.stage,recordCount:state.recordCount,tradeDate:state.tradeDate,startedAt:state.startedAt,finishedAt:state.finishedAt||null,readback:state.readback??null,idempotent:state.idempotent??null,checkpointSaved:!!state.checkpointSaved,rollbackVerified:state.rollbackVerified??null,trustedSnapshotUnchanged:state.trustedSnapshotUnchanged??null,checksum:state.checksum||null,operationWallTimeMs:state.wallTimeMs??null,workerWallTimeMs:null,workerCpuMs:null,workerMemoryBytes:null,metricsSource:'bounded-operation timer; Worker invocation CPU/wall/memory require platform logs',resourceLimit:state.status==='resource_exceeded'?'detected':state.status==='complete'?'not_observed_in_this_request':'unverified',reason:state.reason||null,publicationVerified:false,replicationVerified:false};}
async function readiness(){
 const backup=backupPolicy(),last=parse(await row(lockId)),reasons:string[]=[];
 if(!backup)reasons.push('BACKUP_NOT_VERIFIED');
 if(last&&last.status!=='complete')reasons.push(last.status==='resource_exceeded'?'RESOURCE_LIMIT_REQUIRES_REVIEW':'PREVIOUS_SMOKE_REQUIRES_REVIEW');
 if(backup&&last?.backupHash===await checksum(JSON.stringify(backup)))reasons.push('BACKUP_ACCEPTANCE_ALREADY_USED');
 const active=await db().prepare("SELECT id FROM market_snapshot_jobs WHERE id LIKE 'premium-update-v24:%' AND (lease_until>? OR json_extract(payload,'$.status') IN ('running','resource_exceeded')) LIMIT 1").bind(Date.now()).first<any>();
 if(active)reasons.push('UPDATE_JOB_REQUIRES_REVIEW');
 let trusted:any=null;try{trusted=await sample();}catch(e){reasons.push(diagnosticError(e));}
 return {ready:reasons.length===0,reasons,backup,trusted,last};
}
async function diagnostics(){
 const [status,gate]=await Promise.all([updateStatus(true),readiness()]);
 return {protocol:DIAGNOSTICS.version,source:{siteId:hosting.project_id,binding:'DB',writerRelease:WRITER_CONFIG.release},writer:{...status.writer},datasets:status.states.map((s:any)=>({dataset:s.dataset,effectiveTradeDate:s.effectiveTradeDate||null,status:s.status,stage:s.stage||null,cursor:s.cursor||null,batchId:s.batchId||null,processedItems:s.processedItems??null,totalItems:s.totalItems??null,lastSuccessAt:s.lastSuccessAt||null,lastError:s.lastError?diagnosticError(s.lastError):null})),safety:{ready:gate.ready,reasons:gate.reasons,batchSize:5,backupConfirmed:!!gate.backup,rollback:'isolated-unpublished-only',publishEnabled:false,fullReplayEnabled:false},lastRun:publicProof(gate.last),schedule:{policy:'paused',liveStatus:'not_available',description:'本工具不啟用排程；實際 ChatGPT Automation 狀態需平台確認。'}};
}
async function run(operationId:string,actorHash:string){
 const id='premium-smoke-v25c:'+operationId,existing=parse(await row(id));
 if(existing){if(existing.actorHash!==actorHash)throw Error('DIAGNOSTIC_OPERATION_OWNER_MISMATCH');return {...await diagnostics(),result:publicProof(existing),replayed:true};}
 const gate=await readiness();if(!gate.ready)throw Error(gate.reasons[0]);
 const prior=await row(lockId),startedAt=new Date().toISOString(),lease=Date.now()+90000;
 let state:any={operationId,actorHash,status:'running',stage:'prepare',recordCount:5,tradeDate:gate.trusted.s.dataDate,startedAt,backupHash:await checksum(JSON.stringify(gate.backup)),checkpointSaved:true};
 const claim=await db().prepare('INSERT INTO market_snapshot_jobs(id,lease_until,payload) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET lease_until=excluded.lease_until,payload=excluded.payload WHERE market_snapshot_jobs.payload=? AND market_snapshot_jobs.lease_until<=?').bind(lockId,lease,JSON.stringify(state),prior?.payload||'',Date.now()).run();if(!claim.meta.changes)throw Error('DIAGNOSTIC_SMOKE_ALREADY_RUNNING');
 const checkpoint=async()=>{const payload=JSON.stringify(state);await db().batch([db().prepare('INSERT INTO market_snapshot_jobs(id,lease_until,payload) VALUES (?,0,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').bind(id,payload),db().prepare('UPDATE market_snapshot_jobs SET payload=? WHERE id=? AND lease_until=?').bind(payload,lockId,lease)]);const saved=await row(id);if(saved?.payload!==payload)throw Error('DIAGNOSTIC_CHECKPOINT_READBACK_FAILED');};
 const start=performance.now();await checkpoint();
 try{
  // Exactly five trusted records, two explicit existing Writer steps. NEVER call
  // its publication stage, runUpdateStep, upstream fetch, derive or replication.
  const selected=gate.trusted;
  state.work=await beginRowWrite(selected.key,selected.data,selected.s.dataDate,id,5);state.stage='validate';await checkpoint();
  state.work=await stepRowWrite(state.work);state.stage='write';await checkpoint();
  state.work=await stepRowWrite(state.work);state.stage='readback';await checkpoint();
  const written=await db().prepare('SELECT payload FROM data_snapshot_chunks WHERE key=? AND chunk_index=?').bind(state.work.generation,state.work.lastWrite.index).first<any>();
  if(!written||await checksum(written.payload)!==state.work.lastWrite.digest||await checksum(written.payload)!==await checksum(JSON.stringify(selected.data.rows).slice(1,-1)))throw Error('DIAGNOSTIC_D1_READBACK_FAILED');
  const duplicate=await db().prepare('INSERT INTO data_snapshot_chunks(key,chunk_index,payload) VALUES (?,?,?) ON CONFLICT(key,chunk_index) DO NOTHING').bind(state.work.generation,state.work.lastWrite.index,written.payload).run();
  if(duplicate.meta.changes!==0)throw Error('DIAGNOSTIC_IDEMPOTENCY_FAILED');
  state.readback=true;state.idempotent=true;state.checksum=state.work.lastWrite.digest;state.stage='rollback';await checkpoint();
  if(!state.work.inputKey.startsWith('premium-input:')||!state.work.generation.startsWith(selected.key+':'))throw Error('DIAGNOSTIC_PRIVATE_GENERATION_INVALID');
  await db().batch([db().prepare('DELETE FROM data_snapshot_chunks WHERE key=?').bind(state.work.generation),db().prepare('DELETE FROM data_snapshot_chunks WHERE key=?').bind(state.work.inputKey),db().prepare('DELETE FROM data_snapshots WHERE key=?').bind(state.work.inputKey)]);
  const residue=await db().prepare('SELECT COUNT(*) AS n FROM data_snapshot_chunks WHERE key IN (?,?)').bind(state.work.generation,state.work.inputKey).first<any>();
  const after=await readSnapshot<any>(selected.key,true);
  const leftover=await db().prepare('SELECT key FROM data_snapshots WHERE key=?').bind(state.work.inputKey).first<any>();
  if(residue.n!==0||leftover||!after||await checksum(after.generation+':'+after.updatedAt)!==selected.pointerChecksum)throw Error('DIAGNOSTIC_ROLLBACK_OR_TRUSTED_POINTER_CHANGED');
  state={...state,status:'complete',stage:'complete',rollbackVerified:true,trustedSnapshotUnchanged:true};
 }catch(e){state={...state,status:diagnosticError(e)==='RESOURCE_EXCEEDED'?'resource_exceeded':'failed',reason:diagnosticError(e)};}
 state.finishedAt=new Date().toISOString();state.wallTimeMs=performance.now()-start;await checkpoint();
 await db().prepare('UPDATE market_snapshot_jobs SET lease_until=0 WHERE id=? AND lease_until=?').bind(lockId,lease).run();
 return {...await diagnostics(),result:publicProof(state),replayed:false};
}
export async function sourceWriterDiagnostics(req:Request){
 const vars=env as any,secret=vars.PREMIUM_DATA_SYNC_KEY,stamp=req.headers.get('X-Stock-Lens-Sync-Time')||'',nonce=req.headers.get('X-Stock-Lens-Sync-Nonce')||'';
 try{
  db();if(!secret||vars.DATA_JOB_OWNER_PRIVATE!=='1'||!['GET','POST'].includes(req.method)||Math.abs(Date.now()-Number(stamp))>60000||!/^\d{13}$/.test(stamp)||!validOperationId(nonce))throw Error('DIAGNOSTIC_UNAUTHORIZED');
  const text=req.method==='POST'?await boundedText(new Response(req.body),2048):'';
  const expected=await diagnosticSignature(secret,stamp,nonce,req.method,text),signature=req.headers.get('X-Stock-Lens-Sync-Signature')||'';
  let diff=expected.length^signature.length;for(let i=0;i<expected.length;i++)diff|=expected.charCodeAt(i)^(signature.charCodeAt(i)||0);if(diff)throw Error('DIAGNOSTIC_UNAUTHORIZED');
  if(req.method==='GET')return diagnosticResponse(await diagnostics(),secret,nonce);
  const b=JSON.parse(text);if(Object.keys(b).some(k=>!['idempotencyKey','actorHash'].includes(k))||!validOperationId(b.idempotencyKey)||!/^[a-f0-9]{64}$/.test(b.actorHash))throw Error('DIAGNOSTIC_REQUEST_INVALID');
  return diagnosticResponse(await run(b.idempotencyKey,b.actorHash),secret,nonce);
 }catch(e){const error=diagnosticError(e);return secret?diagnosticResponse({error},secret,nonce,error==='DIAGNOSTIC_UNAUTHORIZED'||error==='DIAGNOSTIC_SOURCE_ONLY'?403:409):Response.json({error:'DIAGNOSTIC_UNAUTHORIZED'},{status:403});}
}
