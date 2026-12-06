import {fetchOfficialJson} from './official-fetch';
import {tpexOfficialFetch} from './tpex-request-headers';
/** Server-only public official GETs. Bounded memory, body, time, concurrency; no bindings or credentials. */
const allowed=new Set(['www.twse.com.tw','openapi.twse.com.tw','mops.twse.com.tw','mopsov.twse.com.tw','mopsfin.twse.com.tw','www.tpex.org.tw']);
// Each injected transport owns its cache; comparison modes cannot reuse each other's responses.
export function createOfficialPublicReader(requestUpstream:typeof fetch=tpexOfficialFetch){
const entries=new Map<string,{at:number;bytes:number;task:Promise<any>}>();let active=0;
function read(url:string,format:'json'|'html'|'csv'='json',timeoutMs=2500){
 const u=new URL(url);if(u.protocol!=='https:'||!allowed.has(u.hostname)||u.username||u.password)throw Error('OFFICIAL_PUBLIC_HOST_REJECTED');
 const cacheKey='official-public-v69:'+url,hit=entries.get(cacheKey);if(hit&&Date.now()-hit.at<900000)return hit.task;
 if(active>=8)return Promise.reject(Error('OFFICIAL_PUBLIC_BUSY'));
 active++;const started=Date.now(),entry={at:started,bytes:0,task:null as any};
 entry.task=(async()=>{let response:Response|undefined;
  try{const init:RequestInit={redirect:'manual',headers:{'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',Accept:format==='json'?'application/json':format==='csv'?'text/csv,text/plain,application/octet-stream':'text/html'},signal:AbortSignal.timeout(timeoutMs)};
   // Dated T86 may move within TWSE. Reuse the one-hop, same-origin guard;
   // never follow cross-host, challenge or error redirects. Other readers stay unchanged.
   response=await (format==='json'&&(u.hostname==='www.tpex.org.tw'||u.hostname==='www.twse.com.tw'&&u.pathname==='/rwd/zh/fund/T86')?fetchOfficialJson(url,init,requestUpstream):requestUpstream(url,init));
   if(!response.ok)throw Error('OFFICIAL_PUBLIC_HTTP_'+response.status);
   if(!new RegExp(format==='json'?'application/json|text/json':format==='csv'?'text/csv|text/plain|application/octet-stream|application/vnd.ms-excel':'text/html','i').test(response.headers.get('content-type')||''))throw Error('OFFICIAL_PUBLIC_CONTENT_TYPE_INVALID');
   const reader=response.body?.getReader();if(!reader)throw Error('OFFICIAL_PUBLIC_BODY_EMPTY');const chunks:Uint8Array[]=[];let length=0;
   try{for(;;){let timer:any;const r:any=await Promise.race([reader.read(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('OFFICIAL_PUBLIC_BODY_TIMEOUT')),Math.max(0,started+timeoutMs-Date.now()));})]).finally(()=>clearTimeout(timer));if(r.done)break;length+=r.value.length;if(length>2000000)throw Error('OFFICIAL_PUBLIC_BYTE_LIMIT');chunks.push(r.value);}}finally{await reader.cancel().catch(()=>{});}
   const bytes=new Uint8Array(length);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}const prefix=new TextDecoder().decode(bytes.slice(0,2048)),encoding=/big5|big-5|ms950/i.test((response.headers.get('content-type')||'')+prefix)?'big5':'utf-8';
   let text:string;try{text=new TextDecoder(encoding,{fatal:true}).decode(bytes);}catch(e){if(format!=='csv'&&!(format==='html'&&u.pathname.startsWith('/nas/t21/')))throw e;text=new TextDecoder('big5',{fatal:true}).decode(bytes);}if(format==='csv'&&/^\s*</.test(text))throw Error('OFFICIAL_RESPONSE_HTML');if(format==='json'&&u.hostname==='www.tpex.org.tw'&&/^\s*</.test(text))throw Error('OFFICIAL_RESPONSE_HTML');const data=format==='json'?JSON.parse(text):text;if(format==='json'&&Array.isArray(data)&&data.length>3000)throw Error('OFFICIAL_PUBLIC_ROW_LIMIT');entry.bytes=length;while([...entries.values()].reduce((n,e)=>n+e.bytes,0)>8000000&&entries.size>1){const oldest=entries.keys().next().value!;if(oldest===cacheKey){const keep=entries.get(cacheKey)!;entries.delete(cacheKey);entries.set(cacheKey,keep);}else entries.delete(oldest);}
   console.info(JSON.stringify({event:'official_analysis_http',origin:u.origin,path:u.pathname,httpStatus:response.status,bytes:length,wallMs:Date.now()-started,persisted:false}));return data;
  }catch(e){if([401,403,429].includes(response?.status||0))entry.at=Date.now()-840000;else if(entries.get(cacheKey)===entry)entries.delete(cacheKey);console.warn(JSON.stringify({event:'official_analysis_http',origin:u.origin,path:u.pathname,httpStatus:response?.status||(e as {httpStatus?:number})?.httpStatus||null,requestedDate:u.pathname==='/rwd/zh/fund/T86'?u.searchParams.get('date'):null,errorCode:e instanceof Error&&/^(TimeoutError|AbortError)$/.test(e.name)?'OFFICIAL_PUBLIC_TIMEOUT':e instanceof Error&&/^[A-Z][A-Z0-9_]+$/.test(e.message)?e.message:'OFFICIAL_PUBLIC_NETWORK_OR_PARSE_ERROR',wallMs:Date.now()-started,persisted:false}));throw e;}
  finally{active--;await response?.body?.cancel().catch(()=>{});}
 })();
 entries.delete(cacheKey);entries.set(cacheKey,entry);while(entries.size>48||[...entries.values()].reduce((n,e)=>n+e.bytes,0)>8000000)entries.delete(entries.keys().next().value!);return entry.task;
}
return Object.assign(read,{invalidate:(url:string)=>entries.delete('official-public-v69:'+url)});
}
export const officialPublicRead=createOfficialPublicReader();

/** Retry one transient read. Denied or rate-limited requests are left to cache fallback. */
export async function officialFundamentalsRead(url:string,format:'json'|'csv'='json'){
 const read=()=>officialPublicRead(url,format,2500);
 try{return await read();}catch(error){
  if(!/^(TimeoutError|AbortError)$/.test((error as Error)?.name||'')&&
   !/^OFFICIAL_PUBLIC_(?:HTTP_50[234]|BODY_TIMEOUT|TIMEOUT)$/.test((error as Error)?.message||''))throw error;
  return read();
 }
}
