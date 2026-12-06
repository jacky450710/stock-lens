import {withLockedApi} from '@/lib/locked-request-access';
/** Only the authenticated signed Source Reader dispatches this resource. */
export const GET=withLockedApi(()=>new Response(null,{status:503}));
