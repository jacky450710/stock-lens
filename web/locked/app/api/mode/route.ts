import {withLockedApi} from '@/lib/locked-request-access';
import {modeResponse} from '@/lib/mode-response';

export const GET=withLockedApi(async (req:Request)=>{
 try{
  const {authenticated}=await import('@/lib/membership');
  const member=await authenticated(req,{provisionAdmin:false});
  if(member.suspended||member.status==='suspended')return modeResponse('unauthorized');
  if(member.role==='admin')return modeResponse('admin');
  if(member.mode==='trial'||member.mode==='member')return modeResponse(member.mode);
 }catch{
  // Anonymous and expired sessions expose the same public mode.
 }
 return modeResponse('unauthorized');
});
