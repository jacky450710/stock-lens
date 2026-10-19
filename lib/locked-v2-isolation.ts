/** V2-local safety boundary. No runtime switch can attach the V1 data plane.
 * Membership code and schema are reused, never its database or credentials.
 * Market code stays intact, but admission is closed until a separately reviewed
 * V2 data grant and independent hosted DB have been verified.
 */
const FORBIDDEN_ENVIRONMENT = [
 'PREMIUM_DATA_UPSTREAM','PREMIUM_DATA_DISPATCH_TOKEN','PREMIUM_DATA_SYNC_KEY',
 'MARKET_SYNC_UPSTREAM','FUGLE_API_KEY','INTRADAY_FUGLE_FALLBACK',
 'INTRADAY_FUGLE_CONTRACT','RESEND_API_KEY','AUTH_EMAIL_FROM',
] as const;
export function assertV2Environment(environment:unknown):void {
 const vars=environment as Record<string,unknown>;
 if(FORBIDDEN_ENVIRONMENT.some(key=>vars[key]!==undefined&&vars[key]!==null))
  throw Error('LOCKED_V2_EXTERNAL_CONFIGURATION_NOT_AUTHORIZED');
}
const MEMBER_PATHS=new Set(['/api/mode','/api/member','/api/admin/members']);
export function v2CapabilityDenied(path:string):Response|null {
 const canonical=path.replace(/\/+$/,'')||'/';
 const operational=canonical==='/mcp'||canonical.startsWith('/mcp/')||canonical==='/internal'||canonical.startsWith('/internal/');
 if(operational||canonical.startsWith('/api/')&&!MEMBER_PATHS.has(canonical))
  return Response.json({error:'LOCKED_V2_MARKET_NOT_CONFIGURED',message:'第二版獨立行情來源尚未授權；會員資料不與第一版共用。'},
   {status:503,headers:{'Cache-Control':'private, no-store'}});
 return null;
}
