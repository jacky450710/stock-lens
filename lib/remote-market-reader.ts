// Server-only consumer of the deployed market-data-service Reader v1 contract.
// No Admin/Writer key, membership, storage binding or background work here.
// @ts-expect-error Hosting supplies Workers bindings; baseline has no generated module declarations.
import {env} from 'cloudflare:workers';
import {latestCompletedDate,priceIntegrity,validDate} from './data-integrity';

export const REMOTE_MARKET_ORIGIN='https://stock-lens-market-data-test.jacky450710.workers.dev';
export const REMOTE_MARKET_PROTOCOL='stock-lens-market-reader-v1';
const MAX_ROWS=2000,MAX_PAGES=20,MAX_BYTES=2_000_000,PAGE_BYTES=220_000;
export class RemoteMarketError extends Error{constructor(public code:string,public httpStatus:number|null=null){super(code);}}
// Same deterministic serialization/hash chain as market-data-service/src/format.ts.
export function remoteCanonical(value:unknown):string{
 if(value===null||typeof value==='boolean'||typeof value==='string')return JSON.stringify(value);
 if(typeof value==='number'&&Number.isFinite(value))return JSON.stringify(value);
 if(Array.isArray(value))return '['+value.map(remoteCanonical).join(',')+']';
 if(value&&typeof value==='object')return '{'+Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>JSON.stringify(k)+':'+remoteCanonical(v)).join(',')+'}';
 throw new RemoteMarketError('REMOTE_NON_CANONICAL_VALUE');
}
export async function remoteSha(text:string){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),v=>v.toString(16).padStart(2,'0')).join('');}
async function headers(key:string,path:string){
 const stamp=String(Math.floor(Date.now()/1000)),nonce=crypto.randomUUID();
 const message=['GET',path,stamp,nonce,await remoteSha('')].join('\n');
 const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const signature=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',k,new TextEncoder().encode(message))),v=>v.toString(16).padStart(2,'0')).join('');
 return {'x-key-id':'reader','x-timestamp':stamp,'x-nonce':nonce,'x-signature':signature,accept:'application/json'};
}
async function boundedPage(response:Response){
 const reader=response.body?.getReader();if(!reader)throw new RemoteMarketError('REMOTE_BODY_MISSING');
 let text='',bytes=0;const decoder=new TextDecoder('utf-8',{fatal:true});
 try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>PAGE_BYTES)throw new RemoteMarketError('REMOTE_PAGE_BYTE_LIMIT');text+=decoder.decode(value,{stream:true});}text+=decoder.decode();
  try{return {page:JSON.parse(text),bytes};}catch{throw new RemoteMarketError('REMOTE_JSON_INVALID');}
 }finally{await reader.cancel().catch(()=>{});}
}
export type RemotePublication={date:string;generation:string;rootHash:string;updatedAt:string;recordCount:number;sourceRecordCount:number;completeness:'partial';volumeUnit:'shares';turnoverUnit:'TWD';rows:any[]};
/** Explicit date/root/count pin, bounded GET pagination, zero retries. */
export async function fetchRemotePublication(config:{key:string;date:string;root:string;count:number},request:typeof fetch=fetch):Promise<RemotePublication>{
 if(!validDate(config.date)||config.date>latestCompletedDate()||!/^[a-f0-9]{64}$/.test(config.root)||!Number.isSafeInteger(config.count)||config.count<1||config.count>MAX_ROWS||!/^[\x21-\x7e]{32,256}$/.test(config.key))throw new RemoteMarketError('REMOTE_CONFIGURATION_INVALID');
 // Stay inside the existing Locked -> Source six-second request budget.
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),4000);
 const rows:any[]=[],seen=new Set<string>();let cursor:number|null=0,generation='',updatedAt='',metadata:any=null,chain='0'.repeat(64),totalBytes=0;
 try{
  for(let pageIndex=0;cursor!==null;pageIndex++){
   if(pageIndex>=MAX_PAGES)throw new RemoteMarketError('REMOTE_PAGE_LIMIT');
   const path='/v1/snapshot?'+new URLSearchParams({key:'official-price-day:TWSE:'+config.date,cursor:String(cursor),...(generation?{version:generation}:{})});
   const response=await request(REMOTE_MARKET_ORIGIN+path,{method:'GET',headers:await headers(config.key,path),redirect:'manual',signal:controller.signal});
   if(!response.ok){await response.body?.cancel();throw new RemoteMarketError(response.status===429?'REMOTE_RATE_LIMITED':response.status===401||response.status===403?'REMOTE_AUTH_FAILED':response.status>=300&&response.status<400?'REMOTE_REDIRECT_REJECTED':'REMOTE_HTTP_ERROR',response.status);}
   if(!/application\/json/i.test(response.headers.get('content-type')||'')){await response.body?.cancel();throw new RemoteMarketError('REMOTE_CONTENT_TYPE_INVALID');}
   const {page,bytes}=await boundedPage(response);totalBytes+=bytes;if(totalBytes>MAX_BYTES)throw new RemoteMarketError('REMOTE_TOTAL_BYTE_LIMIT');
   if(page.protocol!==REMOTE_MARKET_PROTOCOL||page.provenance!=='official'||page.dataDate!==config.date||page.cursor!==cursor||page.totalCount!==config.count||page.rootHash!==config.root||!Array.isArray(page.records)||page.records.length<1||page.records.length>100||!/^[a-f0-9]{64}$/.test(page.generation||'')||!Number.isFinite(Date.parse(page.updatedAt))||Date.parse(page.updatedAt)>Date.now()+60000)throw new RemoteMarketError('REMOTE_PUBLICATION_INVALID');
   if(!generation){generation=page.generation;updatedAt=page.updatedAt;metadata=page.metadata;}
   if(page.generation!==generation||page.updatedAt!==updatedAt||remoteCanonical(page.metadata)!==remoteCanonical(metadata))throw new RemoteMarketError('REMOTE_VERSION_CHANGED');
   if(metadata?.completeness!=='partial'||metadata.volumeUnit!=='shares'||metadata.turnoverUnit!=='TWD'||metadata.schemaVersion!==1||metadata.integrityVersion!=='integrity-v1'||!Number.isSafeInteger(metadata.sourceRecordCount)||metadata.sourceRecordCount<config.count||!Number.isSafeInteger(metadata.excludedUnpriced)||!Number.isSafeInteger(metadata.filteredOutsideCanonicalSymbolScope)||metadata.excludedUnpriced<0||metadata.filteredOutsideCanonicalSymbolScope<0||metadata.sourceRecordCount!==config.count+metadata.excludedUnpriced+metadata.filteredOutsideCanonicalSymbolScope)throw new RemoteMarketError('REMOTE_METADATA_INVALID');
   for(const record of page.records){
    if(record.ordinal!==rows.length||await remoteSha(remoteCanonical(record.row))!==record.sha256)throw new RemoteMarketError('REMOTE_ROW_HASH_INVALID');
    const row=record.row;
    if(seen.has(row.symbol)||row.market!=='上市'||row.tradeDate!==config.date||row.date!==config.date||!/^TWSE\b/.test(row.source||'')||row.integrityVersion!=='integrity-v1'||!['open','high','low','close','volume','turnoverValue'].every(k=>typeof row[k]==='number'&&Number.isFinite(row[k]))||!Number.isSafeInteger(row.volume)||row.turnoverValue<0)throw new RemoteMarketError('REMOTE_ROW_INVALID');
    const verified=priceIntegrity(row,{market:'上市',tradeDate:config.date});
    // Do not revive an undated previous close or publish invented percentage.
    if(verified.change!==row.change||verified.changePercent!==row.changePercent||verified.previousClose!==row.previousClose||verified.previousTradeDate!==row.previousTradeDate||verified.changeUnavailable!==row.changeUnavailable)throw new RemoteMarketError('REMOTE_REFERENCE_INVALID');
    seen.add(row.symbol);rows.push(row);chain=await remoteSha(chain+':'+record.sha256);
   }
   if(rows.length>config.count||page.nextCursor!==null&&(page.nextCursor!==rows.length||!Number.isSafeInteger(page.nextCursor)))throw new RemoteMarketError('REMOTE_CURSOR_INVALID');
   cursor=page.nextCursor;
  }
  if(controller.signal.aborted)throw new RemoteMarketError('REMOTE_TIMEOUT');
  if(rows.length!==config.count||chain!==config.root)throw new RemoteMarketError('REMOTE_ROOT_INVALID');
  return {date:config.date,generation,rootHash:chain,updatedAt,recordCount:rows.length,sourceRecordCount:metadata.sourceRecordCount,completeness:'partial',volumeUnit:'shares',turnoverUnit:'TWD',rows};
 }catch(error){if(controller.signal.aborted)throw new RemoteMarketError('REMOTE_TIMEOUT');if(error instanceof RemoteMarketError)throw error;throw new RemoteMarketError(error instanceof TypeError?'REMOTE_NETWORK_ERROR':'REMOTE_RESPONSE_INVALID');}
 finally{clearTimeout(timer);}
}
let cached:{scope:string;value:RemotePublication}|null=null,pending:{scope:string;task:Promise<RemotePublication>}|null=null,cooldown:{scope:string;until:number;error:RemoteMarketError}|null=null;
export function remoteMarketEnabled(){return (env as any).MARKET_REMOTE_READS_ENABLED==='1';}
export async function remoteMarketPublication():Promise<RemotePublication|null>{
 if(!remoteMarketEnabled())return null;
 const vars=env as any,config={key:vars.MARKET_REMOTE_READER_KEY,date:vars.MARKET_REMOTE_TWSE_DATE,root:vars.MARKET_REMOTE_TWSE_ROOT,count:Number(vars.MARKET_REMOTE_TWSE_COUNT)};
 // Hash the key into the in-memory scope; never print/save it. Rotation must not
 // accidentally reuse an old authorization success or a shared request.
 const scope=JSON.stringify([config.date,config.root,config.count,await remoteSha(typeof config.key==='string'?config.key:'')]);
 if(cached?.scope===scope)return cached.value; // immutable, explicitly pinned
 if(cooldown?.scope===scope&&Date.now()<cooldown.until)throw cooldown.error;
 if(pending?.scope===scope)return pending.task;
 const task=fetchRemotePublication(config).then(value=>{cached={scope,value};console.info(JSON.stringify({event:'market_remote_publication_verified',date:value.date,recordCount:value.recordCount,rootHash:value.rootHash,completeness:value.completeness}));return value;}).catch(error=>{const safe=error instanceof RemoteMarketError?error:new RemoteMarketError('REMOTE_UNAVAILABLE');cooldown={scope,until:Date.now()+(safe.httpStatus===429?300000:60000),error:safe};console.warn(JSON.stringify({event:'market_remote_publication_rejected',errorCode:safe.code,httpStatus:safe.httpStatus}));throw safe;}).finally(()=>{if(pending?.task===task)pending=null;});pending={scope,task};return task;
}
export function remotePublicationSummary(p:RemotePublication){const {rows,...metadata}=p;return {...metadata,protocol:REMOTE_MARKET_PROTOCOL,market:'TWSE',verified:true,source:REMOTE_MARKET_ORIGIN};}
