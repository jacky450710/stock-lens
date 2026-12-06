import {httpDiagnosticClient} from './http-diagnostic-client';
export const HTTP_DIAGNOSTIC_PROTOCOL='source-http-diagnostics-v2';
/** Owner-only, temporary HTTP probes. No DB, provider, membership or job imports. */
export const HTTP_DIAGNOSTIC_PATH='/internal/official-http-diagnostics';
const SOURCE='appgprj_6ac7d3e5dd448191a733e606cae4b7b2';
const targets={
 'tpex-csv-11370':{url:'https://www.tpex.org.tw/web/stock/aftertrading/DAILY_CLOSE_quotes/stk_quote_result.php?l=zh-tw&o=data',bytes:1500000},
 'tpex-csv-11371':{url:'https://www.tpex.org.tw/web/stock/aftertrading/otc_quotes_no1430/stk_wn1430_result.php?l=zh-tw&o=data&se=EW',bytes:1500000},
 'mis-fixed-sample':{url:'https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=tse_2330.tw%7Cotc_6173.tw%7Cotc_6274.tw%7Cotc_3105.tw&json=1&delay=0',bytes:131072},
 'twse-price':{url:'https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?type=ALLBUT0999&response=json',bytes:2000000},
 'tpex-price':{url:'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes',bytes:2000000},
 'twse-institutional':{url:'https://www.twse.com.tw/rwd/zh/fund/T86?selectType=ALLBUT0999&response=json',bytes:2000000},
 'tpex-institutional':{url:'https://www.tpex.org.tw/openapi/v1/tpex_3insti_daily_trading',bytes:2000000},
} as const;
type Target=keyof typeof targets;
type Audit=(entry:Record<string,unknown>)=>void;
const TIMEOUT=5000,WINDOW=600000;
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const reply=(errorCode:string,status:number)=>new Response(JSON.stringify({errorCode,sourceCalled:false,persisted:false,autoRetry:false}),{status,headers});
const digest=async(text:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),v=>v.toString(16).padStart(2,'0')).join('');
const scalar=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:typeof v==='string'&&v.length<=64&&/^[\p{L}\p{N} .,:+%_\/-]*$/u.test(v)?v:null;
function summary(text:string,contentType:string,target:Target){
 if(/^\s*</.test(text))return {format:'html',validation:'NOT_MARKET_DATA',recordCount:null};
 if(/json/i.test(contentType)||/^\s*[\[{]/.test(text)){
  let data:any;try{data=JSON.parse(text);}catch{return {format:'json',validation:'INVALID_JSON',recordCount:null};}
  const rows=Array.isArray(data)?data:Array.isArray(data?.msgArray)?data.msgArray:Array.isArray(data?.data)?data.data:null;
  const scan=rows?.slice(0,3000);
  const dates=scan?Array.from(new Set(scan.map((r:any)=>scalar(r?.d??r?.Date??r?.date??r?.tradeDate)).filter(Boolean))).slice(0,5):[];
  const sample=target==='mis-fixed-sample'&&rows?rows.filter((r:any)=>[['2330','tse'],['6173','otc'],['6274','otc'],['3105','otc']].some(([id,market])=>r?.c===id&&r?.ex===market)).slice(0,4).map((r:any)=>Object.fromEntries(['c','ex','n','d','t','z','pz','y','o','h','l','v'].map(k=>[k,scalar(r[k])]))):undefined;
  return {format:'json',validation:'SCHEMA_OBSERVED_NOT_PROVIDER_VALIDATED',recordCount:rows?.length??null,metadataScanLimit:3000,metadataScanComplete:!!rows&&rows.length<=3000,tradeDate:scalar(data?.date),observedDates:dates,rtcode:scalar(data?.rtcode),sample};
 }
 // Do not count CSV newlines as stocks: quoted cells may contain embedded lines.
 return {format:/csv|text\/plain|octet-stream|excel/i.test(contentType)?'csv-candidate':'unknown',validation:'BODY_RECEIVED_NOT_CSV_VALIDATED',recordCount:null};
}
function page(requestId:string,bootstrap=false){
 const nonce=crypto.randomUUID(),options=Object.keys(targets).map(id=>'<option>'+id+'</option>').join('');
 const script='('+httpDiagnosticClient.toString()+')('+JSON.stringify(HTTP_DIAGNOSTIC_PATH)+','+bootstrap+','+JSON.stringify(requestId)+');';
 return new Response('<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>官方 HTTP 唯讀診斷</title><h1>官方 HTTP 唯讀診斷</h1><p>僅固定目標；不寫入行情或會員資料。日誌可能不完整。MIS 未獲批准不執行。</p>'+ (bootstrap?'<button id="start">開始一次性診斷</button><pre id="out"></pre>':'<select id="target">'+options+'</select><button id="run">執行一次</button><pre id="result"></pre>')+'<script nonce="'+nonce+'">'+script+'</script></html>',{headers:{...headers,'Content-Type':'text/html; charset=utf-8','X-Diagnostic-Request-Id':requestId,'Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
}
function correlation(request:Request){const value=request.headers.get('X-Stock-Lens-Diagnostic-Request-Id');return value&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)?value:crypto.randomUUID();}
/** Limits are isolate-local, not a distributed guarantee. Expiry is checked on every call. */
export function createHttpDiagnostics(){
 let active=false;const attempts=new Map<Target,number>();
 return async function handle(request:Request,vars:Record<string,unknown>,projectId:string,requestUpstream:typeof fetch=fetch,audit:Audit=e=>console.info(JSON.stringify(e))){
  const url=new URL(request.url),now=Date.now(),until=Date.parse(String(vars.SOURCE_HTTP_DIAGNOSTICS_UNTIL||'')),requestId=correlation(request);
  const emit=(stage:string,errorCode:string|null=null)=>audit({event:errorCode?'source_http_diagnostic_rejected':'source_http_diagnostic_stage',protocol:HTTP_DIAGNOSTIC_PROTOCOL,requestId,stage,errorCode,method:request.method,route:url.pathname===HTTP_DIAGNOSTIC_PATH+'/readiness'?'readiness':'diagnostic',observedAt:new Date().toISOString(),sourceCalled:false,persisted:false});
  const respond=(data:Record<string,unknown>,status=200)=>new Response(JSON.stringify({protocol:HTTP_DIAGNOSTIC_PROTOCOL,version:2,enabled:false,ready:false,requestId,errorCode:null,sourceCalled:false,persisted:false,autoRetry:false,...data}),{status,headers:{...headers,'X-Diagnostic-Request-Id':requestId}});
  const reply=(code:string,status:number)=>{emit('REJECTED',code);return respond({stage:'REJECTED',errorCode:code},status);};
  const reject=reply;
  emit(request.method==='POST'?'POST_RECEIVED':'REQUEST_RECEIVED');
  if(projectId!==SOURCE||vars.STOCK_LENS_MODE!=='unlocked'||vars.DATA_JOB_OWNER_PRIVATE!=='1'||vars.SOURCE_HTTP_DIAGNOSTICS_ENABLED!=='1'||!Number.isFinite(until)||until<=now||until-now>WINDOW)return reply('HTTP_DIAGNOSTICS_DISABLED',503);
  const owner=vars.SOURCE_UPDATER_OWNER_USER_ID;
  if(typeof owner!=='string'||!owner||request.headers.get('oai-authenticated-user-id')!==owner||request.headers.has('OAI-Sites-Authorization')||request.headers.has('Authorization')||request.headers.has('X-Market-Reader-Signature'))return reject('HTTP_DIAGNOSTICS_OWNER_REQUIRED',403);
  if(![HTTP_DIAGNOSTIC_PATH,HTTP_DIAGNOSTIC_PATH+'/readiness'].includes(url.pathname)||url.search||!['GET','POST'].includes(request.method)||url.pathname.endsWith('/readiness')&&request.method!=='GET')return reply('HTTP_DIAGNOSTICS_REQUEST_REJECTED',400);
  if(request.method==='GET'){if(url.pathname.endsWith('/readiness')){emit('READY');return respond({stage:'READY',enabled:true,ready:true,expiresAt:new Date(until).toISOString()});}emit('PAGE_LOADED');return page(requestId);}
  if(request.headers.get('Origin')!==url.origin||request.headers.get('Sec-Fetch-Site')!=='same-origin'||request.headers.get('Content-Type')!=='application/json'||request.headers.get('X-Stock-Lens-Diagnostic')!=='readonly-v1')return reply('HTTP_DIAGNOSTICS_CSRF_REJECTED',403);
  if(Number(request.headers.get('content-length')||0)>96)return reply('HTTP_DIAGNOSTICS_BODY_INVALID',400);
  let body:any;const input=request.body?.getReader();if(!input)return reply('HTTP_DIAGNOSTICS_BODY_INVALID',400);
  let raw='',inputBytes=0;const inputDeadline=Date.now()+1000;
  try{for(;;){let timer:ReturnType<typeof setTimeout>|undefined;const chunk=await Promise.race([input.read(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error()),Math.max(0,inputDeadline-Date.now()));})]).finally(()=>clearTimeout(timer));if(chunk.done)break;inputBytes+=chunk.value.byteLength;if(inputBytes>96)throw Error();raw+=new TextDecoder('utf-8',{fatal:true}).decode(chunk.value);}body=JSON.parse(raw);}catch{return reply('HTTP_DIAGNOSTICS_BODY_INVALID',400);}finally{void input.cancel().catch(()=>{});}
  if(!body||Array.isArray(body)||Object.keys(body).join(',')!=='target'||typeof body.target!=='string'||!Object.hasOwn(targets,body.target))return reply('HTTP_DIAGNOSTICS_TARGET_REJECTED',400);
  if(body.target==='mis-fixed-sample'&&vars.SOURCE_HTTP_MIS_PROBE_APPROVED!=='1')return reply('HTTP_DIAGNOSTICS_MIS_TERMS_UNCONFIRMED',403);
  if(Date.now()>=until)return reply('HTTP_DIAGNOSTICS_DISABLED',503);
  const target=body.target as Target;if(active||now-(attempts.get(target)??0)<WINDOW)return reply('HTTP_DIAGNOSTICS_RATE_LIMITED',429);
  active=true;attempts.set(target,now);
  const selected=targets[target],started=performance.now(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),TIMEOUT);
  emit('AUTHORIZED');
  const output:any={protocol:HTTP_DIAGNOSTIC_PROTOCOL,version:2,enabled:true,stage:'AUTHORIZED',errorCode:null,event:'source_http_diagnostic',requestId,runtime:'Sites-Source-Worker',target,requestedAt:new Date(now).toISOString(),requestUrl:selected.url,sourceCalled:true,httpStatus:null,redirect:null,contentType:null,bytesRead:0,bodyComplete:false,bodySha256:null,deadlineMs:TIMEOUT,byteLimit:selected.bytes,persisted:false,providerEnabled:false,autoRetry:false,limiterScope:'isolate',auditStorage:'platform-worker-logs'};
  let reader:ReadableStreamDefaultReader<Uint8Array>|undefined;
  try{
   audit({event:'source_http_diagnostic_stage',protocol:HTTP_DIAGNOSTIC_PROTOCOL,requestId,target,stage:'UPSTREAM_STARTED',sourceCalled:true,persisted:false});
   let abortFetch:()=>void=()=>{};
   const abortedFetch=new Promise<never>((_,reject)=>{abortFetch=()=>reject(Error('HTTP_DIAGNOSTICS_TIMEOUT'));controller.signal.addEventListener('abort',abortFetch,{once:true});});
   const response=await Promise.race([requestUpstream(selected.url,{method:'GET',redirect:'manual',signal:controller.signal,headers:{Accept:target.startsWith('tpex-csv')?'text/csv, text/plain;q=0.9':'application/json','User-Agent':'StockLens-Readonly-Diagnostic/1.0'}}),abortedFetch]).finally(()=>controller.signal.removeEventListener('abort',abortFetch));
   output.httpStatus=response.status;output.contentType=(response.headers.get('content-type')||'').split(';')[0].slice(0,80).replace(/[^a-zA-Z0-9.+\/-]/g,'')||null;
   const location=response.headers.get('location');if(location){let next:URL|null=null;try{next=new URL(location,selected.url);}catch{}output.redirect={sameOrigin:next?.origin===new URL(selected.url).origin,officialHost:!!next&&['www.twse.com.tw','mis.twse.com.tw','www.tpex.org.tw'].includes(next.hostname),knownPath:next?.pathname==='/errors'?'/errors':null,locationSha256:await digest(location),followed:false};}
   if(!response.ok){output.errorCode=response.status>=300&&response.status<400?'HTTP_DIAGNOSTICS_REDIRECT':'HTTP_DIAGNOSTICS_UPSTREAM_HTTP';void response.body?.cancel().catch(()=>{});}
   else{
    if(Number(response.headers.get('content-length')||0)>selected.bytes){void response.body?.cancel().catch(()=>{});throw Error('HTTP_DIAGNOSTICS_BYTE_LIMIT');}
    reader=response.body?.getReader();if(!reader)throw Error('HTTP_DIAGNOSTICS_BODY_MISSING');
    const chunks:Uint8Array[]=[];
    for(;;){if(controller.signal.aborted)throw Error('HTTP_DIAGNOSTICS_TIMEOUT');let rejectAbort:()=>void=()=>{};const aborted=new Promise<never>((_,reject)=>{rejectAbort=()=>reject(Error('HTTP_DIAGNOSTICS_TIMEOUT'));controller.signal.addEventListener('abort',rejectAbort,{once:true});});let chunk:ReadableStreamReadResult<Uint8Array>;try{chunk=await Promise.race([reader.read(),aborted]);}finally{controller.signal.removeEventListener('abort',rejectAbort);}if(chunk.done)break;output.bytesRead+=chunk.value.byteLength;if(output.bytesRead>selected.bytes)throw Error('HTTP_DIAGNOSTICS_BYTE_LIMIT');chunks.push(chunk.value);}
    const bytes=new Uint8Array(output.bytesRead);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.byteLength;}
    output.bodyComplete=true;output.bodySha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
    try{Object.assign(output,summary(new TextDecoder('utf-8',{fatal:true}).decode(bytes),output.contentType||'',target));}catch{output.errorCode='HTTP_DIAGNOSTICS_ENCODING_UNVERIFIED';}
   }
  }catch(e){const message=e instanceof Error?e.message:'';output.errorCode=controller.signal.aborted?'HTTP_DIAGNOSTICS_TIMEOUT':['HTTP_DIAGNOSTICS_BYTE_LIMIT','HTTP_DIAGNOSTICS_BODY_MISSING','HTTP_DIAGNOSTICS_TIMEOUT'].includes(message)?message:'HTTP_DIAGNOSTICS_NETWORK_ERROR';}
  finally{clearTimeout(timer);void reader?.cancel().catch(()=>{});active=false;output.durationMs=Math.round(performance.now()-started);output.stage=output.errorCode?'UPSTREAM_FAILED':'UPSTREAM_COMPLETED';audit(output);}
  return new Response(JSON.stringify(output),{status:200,headers});
 };
}
export const sourceHttpDiagnostics=createHttpDiagnostics();

/** Bootstrap only under freshly verified owner-private platform policy plus
 * matching platform email. This never grants diagnostic authority or changes env. */
export async function sourceIdentityBootstrap(request:Request,vars:Record<string,unknown>,projectId:string){
 const requestId=correlation(request);
 const reply=(errorCode:string,status:number,reason?:string)=>{console.info(JSON.stringify({event:'source_http_diagnostic_rejected',protocol:HTTP_DIAGNOSTIC_PROTOCOL,requestId,stage:'REJECTED',route:'bootstrap',errorCode,sourceCalled:false,persisted:false}));return new Response(JSON.stringify({protocol:HTTP_DIAGNOSTIC_PROTOCOL,version:2,enabled:false,ready:false,errorCode,reason,requestId,sourceCalled:false,persisted:false}),{status,headers});};
 const url=new URL(request.url),until=Date.parse(String(vars.SOURCE_HTTP_BOOTSTRAP_UNTIL||'')),now=Date.now();
 const reason=projectId!==SOURCE?'SOURCE_ID_MISMATCH':vars.DATA_JOB_OWNER_PRIVATE!=='1'?'PRIVATE_POLICY_NOT_CONFIGURED':vars.STOCK_LENS_MODE!=='unlocked'?'SOURCE_MODE_INVALID':!Number.isFinite(until)?'DEADLINE_MISSING_OR_INVALID':until<=now?'DEADLINE_EXPIRED':until-now>1800000?'DEADLINE_TOO_FAR':null;
 if(reason)return reply('HTTP_IDENTITY_BOOTSTRAP_DISABLED',503,reason);
 if(request.method!=='GET'||url.pathname!==HTTP_DIAGNOSTIC_PATH+'/bootstrap'||url.search||request.headers.has('Authorization')||request.headers.has('OAI-Sites-Authorization')||request.headers.has('X-Market-Reader-Signature'))return reply('HTTP_IDENTITY_BOOTSTRAP_REJECTED',403);
 const user=request.headers.get('oai-authenticated-user-id'),email=request.headers.get('oai-authenticated-user-email');
 if(!user||!/^[-a-zA-Z0-9_:]{1,128}$/.test(user)||!email||await digest(email.trim().toLowerCase())!==vars.SOURCE_HTTP_BOOTSTRAP_OWNER_EMAIL_SHA256)return reply('HTTP_IDENTITY_BOOTSTRAP_OWNER_REQUIRED',403);
 console.info(JSON.stringify({event:'source_http_diagnostic_stage',protocol:HTTP_DIAGNOSTIC_PROTOCOL,requestId,stage:'PAGE_LOADED',route:'bootstrap',ownerVerified:true,sourceCalled:false,persisted:false}));
 return page(requestId,true);
}
