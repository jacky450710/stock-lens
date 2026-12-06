import {withLockedApi} from '@/lib/locked-request-access';
import {updateStatus} from '@/lib/premium-data-update';
async function GETImpl(){return Response.json(await updateStatus(),{headers:{'Cache-Control':'no-store'}})}

export const GET=withLockedApi(GETImpl);
