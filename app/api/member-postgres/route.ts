import {withLockedApi} from '@/lib/locked-request-access';
import {sameOrigin,AccessError,failure} from '@/lib/membership';
import {registerPostgresMember,loginPostgresMember,readPostgresSession,logoutPostgresMember} from '@/lib/locked-v2-postgres-member-adapter';

// Parallel, opt-in endpoint. Existing /api/member and D1 remain unchanged.
// Disabled by default and always guarded by locked request policy.
async function GETImpl(request:Request){
 try {
  const member=await readPostgresSession(request);
  return Response.json({member,locked:true,verificationAvailable:false,recent:[]},{headers:{'Cache-Control':'no-store'}});
 }catch(error){return failure(error);}
}
async function POSTImpl(request:Request){
 try{
  sameOrigin(request);
  const payload=await request.json() as Record<string,unknown>;
  if(payload.action==='signup'){
   if(payload.password!==payload.passwordConfirm)throw new AccessError('兩次輸入的密碼不一致',400);
   const member=await registerPostgresMember(String(payload.email??''),String(payload.password??''));
   return Response.json({member,verificationSent:false},{headers:{'Cache-Control':'no-store'}});
  }
  if(payload.action==='login'){
   const result=await loginPostgresMember(String(payload.email??''),String(payload.password??''));
   return Response.json({member:result.member},{headers:{'Cache-Control':'no-store','Set-Cookie':result.cookie}});
  }
  if(payload.action==='logout'){
   const cookie=await logoutPostgresMember(request);
   return Response.json({ok:true},{headers:{'Cache-Control':'no-store','Set-Cookie':cookie}});
  }
  throw new AccessError('此操作尚未啟用',503);
 }catch(error){return failure(error);}
}
// Route cannot be reached until explicitly added to the Locked policy registry.
export const GET=withLockedApi(GETImpl);
export const POST=withLockedApi(POSTImpl);
