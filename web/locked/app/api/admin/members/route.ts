import {withLockedApi} from '@/lib/locked-request-access';
import {sameOrigin,failure,AccessError} from '@/lib/membership';
import {sessionOperation} from '@/lib/locked-v2-postgres-member-adapter';
async function GETImpl(req:Request){try{const u=new URL(req.url);return Response.json(await sessionOperation(req,'admin_list',{q:u.searchParams.get('q')||'',status:u.searchParams.get('status')||'all',memberId:u.searchParams.get('memberId')}));}catch(e){return failure(e);}}
async function POSTImpl(req:Request){try{sameOrigin(req);const raw=await req.text();if(raw.length>16384)throw new AccessError('請求過大',413);return Response.json(await sessionOperation(req,'admin_action',JSON.parse(raw)));}catch(e){return failure(e);}}
export const GET=withLockedApi(GETImpl);export const POST=withLockedApi(POSTImpl);
