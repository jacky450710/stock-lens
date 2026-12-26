import {AsyncLocalStorage} from 'node:async_hooks';
import {assertSiteConfiguration,SiteConfigurationError,marketReadsEnabled} from './site-mode';
import {authenticated,AccessError,failure} from './membership';
import {assertMarketReaderConfigured,lockedMarketResponse} from './locked-v2-market-reader';
import {MarketReaderError,readerError} from './market-reader-protocol';
import {jsonUtf8} from './json-response';
// Vinext can recreate the Request before invoking the route. Share only the
// signed session lookup, never an authorization decision or a stock receipt.
type Admission = {url:string; method:string; cookie:string|null; lookup?:ReturnType<typeof authenticated>};
const requests=new AsyncLocalStorage<Admission>();
export function withLockedRequest<T>(request:Request,run:()=>Promise<T>){
 return requests.run({url:request.url,method:request.method,cookie:request.headers.get('cookie')},run);
}
function readMember(request:Request){
 const scope=requests.getStore();
 const lookup=()=>authenticated(request,{provisionAdmin:false});
 if(!scope||scope.url!==request.url||scope.method!==request.method||scope.cookie!==request.headers.get('cookie'))return lookup();
 return scope.lookup??=lookup();
}

export type ApiAccess = 'authentication' | 'mode' | 'member' | 'stock' | 'admin' | 'source-only' | 'denied';
/** Exhaustive policy registry. New routes are denied until explicitly reviewed. */
export const LOCKED_API_POLICY:Readonly<Record<string,ApiAccess>>=Object.freeze({
 '/api/member-postgres':'authentication','/api/member':'authentication','/api/mode':'mode',
 '/api/today-dashboard':'member','/api/today-market-summary':'member','/api/youtube-analysis':'member',
 '/api/tdcc-summary':'member','/api/search':'member','/api/data-status':'member',
 '/api/market-heatmap':'member','/api/market-flow':'member','/api/star-map':'member',
 '/api/stock':'stock','/api/intraday':'stock','/api/quote':'stock',
 '/api/peer-pe':'stock','/api/stock-news':'stock','/api/stock-summary':'stock',
 '/api/diagnostics':'stock','/api/institutional':'stock',
 '/api/tdcc':'stock','/api/etf-flow':'stock','/api/institutional-anomaly':'stock',
 '/api/consistency-audit':'admin','/api/admin/members':'admin',
 '/api/admin/data-update':'admin','/api/admin/writer-diagnostics':'admin',
 '/api/data-refresh':'admin',
 '/api/trusted-stock-data':'source-only',
});
export function accessFailure(error:unknown):Response {
 if(error instanceof MarketReaderError)return readerError(error);
 if(!(error instanceof SiteConfigurationError))return failure(error);
 return jsonUtf8({error:error.message,errorCode:error.message,autoRetry:false},{status:503,headers:{'Cache-Control':'private, no-store'}});
}
function canonicalPath(path:string){return path.replace(/\/+$/,'')||'/';}
/** Both entry points independently enforce route, origin, role and entitlement. */
async function authorize(request:Request,policy?:ApiAccess){
  assertSiteConfiguration();
  const url=new URL(request.url),path=canonicalPath(url.pathname);
  const operationalRefresh=url.searchParams.get('refresh')==='1'&&(['/api/market-flow','/api/institutional-anomaly'].includes(path)||path==='/api/market-heatmap'&&!['GET','HEAD'].includes(request.method));
  const access=policy??(operationalRefresh?'admin':LOCKED_API_POLICY[path])??'denied';
  if(access==='denied'||access==='source-only')throw new AccessError('此部署不提供此介面',403,'LOCKED_API_DISABLED');
  if(access==='authentication'||access==='mode')return null;
  const member=await readMember(request);
  if(!['GET','HEAD','OPTIONS'].includes(request.method)&&request.headers.get('origin')!==url.origin)throw new AccessError('跨站操作已拒絕',403,'MEMBER_CSRF_REJECTED');
  if(access==='admin'){
   if(member.role!=='admin'||member.status==='suspended')throw new AccessError('沒有管理權限',403,'ADMIN_REQUIRED');
   if(path!=='/api/admin/members'&&path!=='/admin')throw new AccessError('第二版尚未啟用管理性資料更新',503,'LOCKED_V2_OPERATION_DISABLED');
   return null;
  }
  if(!marketReadsEnabled())throw new AccessError('第二版可信資料讀取尚未授權',503,'MARKET_READER_DISABLED');
  assertMarketReaderConfigured();
  if(member.status==='suspended')throw new AccessError('會員已停用',403,'MEMBER_NOT_ENTITLED');
  if(access==='stock'){
   const symbol=url.searchParams.get('id')||url.searchParams.get('symbol')||'';
   if(/^\d{4,6}$/.test(symbol)){
    // The authorized Source supplies the trade date; no obsolete local D1 lookup.
    // Entitlement is rechecked against that date before releasing data or charging.
    return member;
   }
  }
  if(!member.canAnalyze)throw new AccessError('沒有存取權限',member.status==='trial'&&member.remaining===0?402:403);
  return member;
}
export async function checkLockedRequest(request:Request,policy?:ApiAccess):Promise<Response|null>{
 try{await authorize(request,policy);return null;}catch(error){return accessFailure(error);}
}
/** Route-local boundary remains effective when handlers are invoked without Worker. */
export function withLockedApi<T extends Request>(handler:(request:T)=>Response|Promise<Response>){
 return async(request:T):Promise<Response>=>{
  try{
   const member=await authorize(request);
   const response=member?await lockedMarketResponse(request,member):await handler(request),headers=new Headers(response.headers);
   if(headers.get('Content-Type')?.toLowerCase().startsWith('application/json'))headers.set('Content-Type','application/json; charset=utf-8');
   headers.set('Cache-Control','private, no-store');
   return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
  }catch(error){return accessFailure(error);}
 };
}
