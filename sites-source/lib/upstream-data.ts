export class UpstreamRequestError extends Error {
 constructor(public httpStatus:number|null,public responseBody:unknown){super('UPSTREAM_REQUEST_FAILED');this.name='UpstreamRequestError'}
}
export function sanitizedBody(value:any):any {
 if(Array.isArray(value))return value.map(sanitizedBody);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,/token|secret|authorization|password|key/i.test(k)?'[redacted]':sanitizedBody(v)]));
 return typeof value==='string'?value.replace(/Bearer\s+\S+/gi,'Bearer [redacted]').replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,'[redacted]'):value;
}
export async function requestMarketJSON(url:URL,context:{symbol:string;market:string},headers:Record<string,string>={}){
 let status:number|null=null,body:unknown=null;
 try{const r=await fetch(url,{method:'GET',headers,cache:'no-store',signal:AbortSignal.timeout(18000)});status=r.status;const text=await r.text();try{body=JSON.parse(text)}catch{body=text.slice(0,2000)};
  if(!r.ok||(body as any)?.status&&Number((body as any).status)!==200)throw new UpstreamRequestError(status,sanitizedBody(body));
  return body as any;
 }catch(e){const safe=sanitizedBody(body);console.error('market_upstream_request',{...context,endpoint:url.origin+url.pathname,parameters:sanitizedBody(Object.fromEntries(url.searchParams)),httpStatus:status,responseBody:safe,timestamp:new Date().toISOString()});throw e instanceof UpstreamRequestError?e:new UpstreamRequestError(status,safe)}
}
export function adjustmentFailure(error:unknown){return error instanceof UpstreamRequestError?'REQUEST_FAILED':'DATA_UNAVAILABLE'}
