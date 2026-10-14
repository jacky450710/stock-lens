import {env} from 'cloudflare:workers';
import hosting from '../.openai/hosting.json';
import {requireAdmin,sameOrigin,failure,AccessError,digest} from './membership';
import {boundedText} from './premium-batch-writer';
import {updateStatus} from './premium-data-update';
import {DIAGNOSTICS,validOperationId,requestSourceDiagnostics,diagnosticError} from './writer-diagnostics-protocol';

const headers={'Cache-Control':'no-store'};
function destinationOnly(){if(hosting.project_id!==DIAGNOSTICS.lockedId)throw new AccessError('僅限 Premium Locked 診斷工具',403);}
async function haltedAttempt(){return (env as any).DB.prepare("SELECT id FROM admin_actions WHERE action='writer_smoke' AND json_extract(after_state,'$.status') IN ('running','resource_exceeded') LIMIT 1").first();}
export async function adminWriterDiagnostics(req:Request){
 try{
  const admin=await requireAdmin(req);destinationOnly();
  if(req.method==='GET'){
   const local=await updateStatus(true);let source:any;
   try{source=await requestSourceDiagnostics();}catch(e){source={source:null,safety:{ready:false,batchSize:5,reasons:[diagnosticError(e)]},datasets:[],lastRun:null,schedule:{policy:'paused',liveStatus:'not_available'}};}
   if(await haltedAttempt())source.safety={...source.safety,ready:false,reasons:[...(source.safety?.reasons||[]),'PREVIOUS_SMOKE_REQUIRES_REVIEW']};
   const last=(await (env as any).DB.prepare("SELECT after_state FROM admin_actions WHERE actor_id=? AND action='writer_smoke' ORDER BY created_at DESC LIMIT 1").bind(admin.id).first())?.after_state;
   return Response.json({...source,destination:{siteId:hosting.project_id,binding:'DB',writerRelease:local.writer.release,datasets:local.states.map((s:any)=>({dataset:s.dataset,effectiveTradeDate:s.effectiveTradeDate||null,status:s.status,stage:s.stage||null,lastError:s.lastError?diagnosticError(s.lastError):null}))},lastAttempt:last?JSON.parse(last):null},{headers});
  }
  if(req.method!=='POST')return new Response(null,{status:405,headers});
  sameOrigin(req);if(Number(req.headers.get('content-length')||0)>2048)throw new AccessError('請求過大',413);const text=await boundedText(new Response(req.body),2048);
  const body=JSON.parse(text);if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>k!=='idempotencyKey')||!validOperationId(body.idempotencyKey))throw new AccessError('驗收工作識別碼無效',400);
  const db=(env as any).DB as D1Database,id='writer-smoke:'+body.idempotencyKey;
  const previous=await db.prepare('SELECT actor_id,after_state FROM admin_actions WHERE id=?').bind(id).first<any>();
  if(previous){if(previous.actor_id!==admin.id)throw new AccessError('工作識別碼已使用',409);return Response.json({...JSON.parse(previous.after_state),replayed:true},{headers});}
  if(await haltedAttempt())throw new AccessError('前次驗收中斷或資源超限，請先檢查；禁止重送新工作',409);
  // Persist the authorized attempt before Source; a lost reply never retries it.
  const inserted=await db.prepare("INSERT INTO admin_actions(id,member_id,actor_id,action,note,before_state,after_state,created_at) VALUES (?,?,?,'writer_smoke','Premium Source 5 筆隔離驗收','{}',?,?) ON CONFLICT(id) DO NOTHING").bind(id,admin.id,admin.id,JSON.stringify({status:'running',operationId:body.idempotencyKey}),Date.now()).run();
  if(!inserted.meta.changes)return Response.json({status:'running',operationId:body.idempotencyKey,replayed:true},{headers});
  let result:any;
  try{
   const preflight=await requestSourceDiagnostics();
   if(!preflight.safety?.ready)result={status:'blocked',operationId:body.idempotencyKey,reasons:preflight.safety?.reasons||['SAFETY_NOT_CONFIRMED']};
   else{const response=await requestSourceDiagnostics({idempotencyKey:body.idempotencyKey,actorHash:await digest(DIAGNOSTICS.lockedId+':'+admin.id)});result={status:response.result?.status||'blocked',operationId:body.idempotencyKey,result:response.result};}
  }catch(e){const reason=diagnosticError(e);result={status:reason==='RESOURCE_EXCEEDED'?'resource_exceeded':'blocked',operationId:body.idempotencyKey,reasons:[reason],automaticRetry:false};}
  await db.prepare('UPDATE admin_actions SET after_state=? WHERE id=? AND actor_id=?').bind(JSON.stringify(result),id,admin.id).run();
  return Response.json(result,{headers});
 }catch(e){if(e instanceof SyntaxError)return Response.json({error:'無效的請求格式'},{status:400,headers});return failure(e);}
}
