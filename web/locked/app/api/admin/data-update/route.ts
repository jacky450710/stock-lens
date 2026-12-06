import {withLockedApi} from '@/lib/locked-request-access';
import {requireAdmin,sameOrigin,failure} from '@/lib/membership';
import {updateStatus} from '@/lib/premium-data-update';
async function GETImpl(req:Request){try{await requireAdmin(req);return Response.json(await updateStatus(true),{headers:{'Cache-Control':'no-store'}})}catch(e){return failure(e)}}
// The Worker intercepts POST after its role/origin guard and acknowledges 202
// before running one leased background step.
async function POSTImpl(req:Request){try{sameOrigin(req);await requireAdmin(req);return Response.json({status:'queued'},{status:202})}catch(e){return failure(e)}}

export const GET=withLockedApi(GETImpl);
export const POST=withLockedApi(POSTImpl);
