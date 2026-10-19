import {probeApiDenied} from '../probe/server-boundary';
import {v2CapabilityDenied} from './locked-v2-isolation';
import {assertSiteConfiguration,SiteConfigurationError} from './site-mode';
import {authenticated,assertMemberStockAccess,AccessError} from './membership';
import {readSnapshot} from './server-snapshot';

export type ApiAccess = 'authentication' | 'mode' | 'member' | 'stock' | 'admin' | 'source-only' | 'denied';
/** Exhaustive policy registry. New routes are denied until explicitly reviewed. */
export const LOCKED_API_POLICY:Readonly<Record<string,ApiAccess>>=Object.freeze({
 '/api/member':'authentication','/api/mode':'mode',
 '/api/search':'member','/api/data-status':'member',
 '/api/market-heatmap':'member','/api/market-flow':'member','/api/star-map':'member',
 '/api/stock':'stock','/api/intraday':'stock','/api/quote':'stock',
 '/api/peer-pe':'stock','/api/stock-news':'stock','/api/stock-summary':'stock',
 '/api/diagnostics':'stock','/api/institutional':'stock',
 '/api/etf-flow':'stock','/api/institutional-anomaly':'stock',
 '/api/consistency-audit':'admin','/api/admin/members':'admin',
 '/api/admin/data-update':'admin','/api/admin/writer-diagnostics':'admin',
 '/api/data-refresh':'admin',
 '/api/trusted-stock-data':'source-only',
});
export function accessFailure(error:unknown):Response {
 const status=error instanceof SiteConfigurationError?503:error instanceof AccessError?error.status:503;
 const message=error instanceof SiteConfigurationError?error.message:error instanceof AccessError?error.message:'ACCESS_CHECK_UNAVAILABLE';
 return Response.json({error:message},{status,headers:{'Cache-Control':'private, no-store'}});
}
function canonicalPath(path:string){return path.replace(/\/+$/,'')||'/';}
/** Read-only admission: no provisioning, trial consumption, background work or fetch. */
export async function checkLockedRequest(request:Request,policy?:ApiAccess):Promise<Response|null>{
 return probeApiDenied();
}
/** Route-local boundary remains effective when handlers are invoked without Worker. */
export function withLockedApi<T extends Request>(handler:(request:T)=>Response|Promise<Response>){
 return async(request:T):Promise<Response>=>{
  const denied=await checkLockedRequest(request);if(denied)return denied;
  try{
   const response=await handler(request),headers=new Headers(response.headers);
   headers.set('Cache-Control','private, no-store');
   return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
  }catch(error){return accessFailure(error);}
 };
}
