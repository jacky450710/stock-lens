import {withLockedApi} from '@/lib/locked-request-access';

export const GET=withLockedApi(()=>new Response(null,{status:503}));
