/** Probe-only denial. Never authenticates, accesses DB or fetches. */
export function probeApiDenied(){return Response.json({error:'PROBE_MEMBERSHIP_AND_DATA_API_DISABLED',message:'私人合成應用測試；會員、資料庫及伺服器行情服務未啟用。'},{status:503,headers:{'Cache-Control':'private, no-store'}});}
export function probeBlockedPath(path:string){
 let decoded;try{decoded=decodeURIComponent(path);}catch{return true;}
 return /^\/(api|internal|admin|account|membership-preview|mcp)(\/|$)/i.test(decoded)||decoded==='/_vinext/image';
}
export const PROBE_CSP="default-src 'self'; connect-src 'none'; img-src 'self' data:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
