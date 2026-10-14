import {env} from 'cloudflare:workers';
import {locked} from './site-mode';
import {requireAdmin,sameOrigin,failure} from './membership';
import {UPDATE_DATASETS,type UpdateDataset} from './data-update-policy';
import {runUpdateStep,updateStatus} from './premium-data-update';
export async function dataUpdateResponse(req:Request){
 try{
  if((env as any).DATA_JOB_OWNER_PRIVATE!=='1')return Response.json({error:'UPDATER_ACCESS_NOT_CONFIGURED'},{status:403});
  // Dispatch consumes the same-Site service token. A visitor cannot impersonate
  // unattended access: browser requests carry identity/cookie/origin and must
  // pass the existing Locked administrator guard.
  const visitor=!!(req.headers.get('oai-authenticated-user-id')||req.headers.get('cookie')||req.headers.get('origin'));
  if(visitor&&locked())await requireAdmin(req);
  if(req.headers.get('origin'))sameOrigin(req);
  if(req.method==='GET')return Response.json(await updateStatus(true),{headers:{'Cache-Control':'no-store'}});
  if(req.method!=='POST')return new Response(null,{status:405});
  if(Number(req.headers.get('content-length')||0)>4096)return Response.json({error:'REQUEST_TOO_LARGE'},{status:413});
  const text=await req.text();if(new TextEncoder().encode(text).byteLength>4096)return Response.json({error:'REQUEST_TOO_LARGE'},{status:413});const b:any=JSON.parse(text);if(b.dataset&&!UPDATE_DATASETS.includes(b.dataset))return Response.json({error:'INVALID_DATASET'},{status:400});
  return Response.json(await runUpdateStep(b.dataset as UpdateDataset,b.startDate,{batchSize:b.batchSize,recoverInterrupted:b.recoverInterrupted===true}),{headers:{'Cache-Control':'no-store'}});
 }catch(e){return failure(e)}
}
