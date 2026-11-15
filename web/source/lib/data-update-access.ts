import {readonlyMarketInspection} from './market-readonly-inspection';
import {env} from 'cloudflare:workers';
import {writerVerification} from './premium-writer-verification';
import {locked} from './site-mode';
import {requireAdmin,sameOrigin,failure} from './membership';
import {UPDATE_DATASETS,type UpdateDataset} from './data-update-policy';
import {runUpdateStep,updateStatus} from './premium-data-update';
export async function dataUpdateResponse(req:Request){
 try{
  if((env as any).DATA_JOB_OWNER_PRIVATE!=='1')return Response.json({error:'UPDATER_ACCESS_NOT_CONFIGURED'},{status:403});
  // Read-only inspection must never enter legacy membership provisioning.
  if(req.method==='GET'&&new URL(req.url).searchParams.get('operation')==='inspect-readonly'){
   if((env as any).STOCK_LENS_MODE!=='unlocked')return Response.json({error:'READONLY_SOURCE_MODE_INVALID'},{status:503,headers:{'Cache-Control':'private, no-store'}});
   if(req.headers.get('origin'))sameOrigin(req);
   return readonlyMarketInspection(req);
  }
  // Dispatch consumes the same-Site service token. A visitor cannot impersonate
  // unattended access: browser requests carry identity/cookie/origin and must
  // pass the existing Locked administrator guard.
  const visitor=!!(req.headers.get('oai-authenticated-user-id')||req.headers.get('cookie')||req.headers.get('origin'));
  if(visitor&&locked())await requireAdmin(req);
  if(req.headers.get('origin'))sameOrigin(req);
  if(req.method==='GET'){const url=new URL(req.url);return Response.json(url.searchParams.get('operation')==='inspect'?await writerVerification('inspect',url.searchParams.get('dataset')||''):await updateStatus(true),{headers:{'Cache-Control':'no-store'}});}
  if(req.method!=='POST')return new Response(null,{status:405});
  if(Number(req.headers.get('content-length')||0)>4096)return Response.json({error:'REQUEST_TOO_LARGE'},{status:413});
  const text=await req.text();if(new TextEncoder().encode(text).byteLength>4096)return Response.json({error:'REQUEST_TOO_LARGE'},{status:413});const b:any=JSON.parse(text);if(b.dataset&&!UPDATE_DATASETS.includes(b.dataset))return Response.json({error:'INVALID_DATASET'},{status:400});
  if(b.operation){if(!['replay-last-batch','abort-unpublished'].includes(b.operation))return Response.json({error:'INVALID_OPERATION'},{status:400});return Response.json(await writerVerification(b.operation,b.dataset,b),{headers:{'Cache-Control':'no-store'}});}
  return Response.json(await runUpdateStep(b.dataset as UpdateDataset,b.startDate,{batchSize:b.batchSize,recoverInterrupted:b.recoverInterrupted===true}),{headers:{'Cache-Control':'no-store'}});
 }catch(e){const message=e instanceof Error?e.message:String(e);if(message.startsWith('VERIFICATION_'))return Response.json({error:message},{status:message==='VERIFICATION_SOURCE_ONLY'?403:409,headers:{'Cache-Control':'no-store'}});return failure(e)}
}
