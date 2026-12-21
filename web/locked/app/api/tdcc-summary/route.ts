import {withLockedApi} from '@/lib/locked-request-access';

const unavailable = () => new Response(null,{status:503});
export const GET=withLockedApi(unavailable);
export const HEAD=withLockedApi(unavailable);
