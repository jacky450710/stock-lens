import {recordTpexHttp} from './tpex-http-evidence';
import {tpexOfficialFetch} from './tpex-request-headers';
/** One same-origin official redirect only; never forward credentials or follow arbitrary hosts. */
export async function fetchOfficialJson(url:string,options:RequestInit={},requestUpstream:typeof fetch=tpexOfficialFetch){
 const target=new URL(url);if(target.protocol!=='https:'||!['www.tpex.org.tw','www.twse.com.tw'].includes(target.hostname))throw Error('OFFICIAL_HOST_REJECTED');
 const init={...options,redirect:'manual' as RequestRedirect};let response=await requestUpstream(target,init),calls=1;recordTpexHttp(target,response);
 // The original Sites updater uses this adapter too. One fixed same-official-host
 // alternative recovers MI_INDEX 5xx without new Cloudflare credentials.
 if(target.hostname==='www.twse.com.tw'&&target.pathname==='/rwd/zh/afterTrading/MI_INDEX'&&response.status>=500&&response.status<=599){
  await response.body?.cancel();const alternate=new URL(target);alternate.pathname='/exchangeReport/MI_INDEX';calls++;
  response=await requestUpstream(alternate,init);
 }

 if([301,302,303,307,308].includes(response.status)){
  if(calls>=2){await response.body?.cancel();throw Object.assign(Error('OFFICIAL_REDIRECT_LIMIT'),{httpStatus:response.status});}
  const location=response.headers.get('location');
  if(target.hostname==='www.twse.com.tw'&&target.pathname==='/rwd/zh/fund/T86'){const safe=location?new URL(location,target):null;console.info(JSON.stringify({event:'official_twse_redirect',httpStatus:response.status,origin:target.origin,path:target.pathname,redirectOrigin:safe?.origin||null,redirectPath:safe?.pathname||null,redirectQueryKeys:safe?[...safe.searchParams.keys()]:[],followed:false}));}
  if(target.hostname==='www.tpex.org.tw'){const safe=location?new URL(location,target):null;console.warn(JSON.stringify({event:'official_tpex_redirect',httpStatus:response.status,origin:target.origin,path:target.pathname,contentType:response.headers.get('content-type'),redirectOrigin:safe?.origin||null,redirectPath:safe?.pathname||null,redirectQueryKeys:safe?[...safe.searchParams.keys()]:[],followed:false}));}if(!location)throw Object.assign(Error('OFFICIAL_REDIRECT_MISSING'),{httpStatus:response.status});
  const next=new URL(location,target);
  let pathname:string;try{pathname=decodeURIComponent(next.pathname);}catch{throw Object.assign(Error('OFFICIAL_REDIRECT_REJECTED'),{httpStatus:response.status});}
  if(next.username||next.password||next.origin!==target.origin||/login|captcha|challenge/i.test(pathname))throw Object.assign(Error('OFFICIAL_REDIRECT_REJECTED'),{httpStatus:response.status});
  if(/(?:^|\/)errors?(?:\/|$|\.)/i.test(pathname))throw Object.assign(Error('OFFICIAL_REDIRECT_ERROR_PAGE'),{httpStatus:response.status});
  for(const [key,value]of target.searchParams)if(!next.searchParams.has(key))next.searchParams.set(key,value);
  response=await requestUpstream(next,init);recordTpexHttp(next,response);
 }
 if(response.ok&&/text\/html|application\/xhtml/i.test(response.headers.get('content-type')||''))throw Object.assign(Error('OFFICIAL_RESPONSE_HTML'),{httpStatus:response.status});
 return response;
}
