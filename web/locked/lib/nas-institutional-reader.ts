import {waitUntil} from 'cloudflare:workers';
import {recordNasRead,type NasReadAttempt} from './nas-read-context';
import {marketReaderEnvironment} from './site-mode';
import {validDate,latestCompletedDate} from './data-integrity';
import {institutionalPeriods} from './institutional-periods';

type Group='foreign'|'trust'|'dealer'|'total';
type NasDay=Record<Group,number>&{symbol:string;date:string;unit:string;basis?:string};
type NasPeriod=Record<Group,number|null>&{period:number;availableDays:number;complete:boolean};
type FileInfo={path:string;sha256:string;bytes:number};
export type NasIndex={documentType:string;generationId:string;targetTradeDate:string;generatedAt:string;unit:string;count?:number;expectedDatesByMarket:Record<string,string[]>;reportProofs:Record<string,Record<string,{source:string;rawVerified:boolean;rawHash:string}>>;calendarUnresolvedClosures?:{market:string;date:string}[];shards:(FileInfo&{market:string;prefix:string})[]};
export type StockMarginEstimate={tradeDate:string;loanRatio:number;marginBalance:number;estMarginCost:number|null;
 estMaintenance:number|null;history:[date:string,cost:number|null,maintenance:number|null][]};
export type NasShard={documentType:string;generationId:string;targetTradeDate:string;unit:string;market:string;prefix:string;count:number;stocks:{symbol:string;market:string;daily:NasDay[];periods:NasPeriod[];calendarEvidencePendingDates?:string[];marginEstimate?:StockMarginEstimate}[]};
type Descriptor={generationId:string;targetTradeDate:string;path:string;sha256:string};
type Manifest={generationId:string;targetTradeDate:string;quality:{dailyMarketPublishable:boolean};files:Record<string,FileInfo>};
export class NasReaderError extends Error {
 constructor(public code:string,public path:string,public httpStatus:number|null=null,public attempts:NasReadAttempt[]=[]){super(code);this.name='NasReaderError';}
}
const newsObjects={news:'news_latest.json',briefing:'briefing_latest.json','earnings-calls':'earnings_calls_latest.json','youtube-analysis':'youtube_analysis_latest.json','gooaye-mentions':'gooaye-mentions.json'} as const;
export function isNewsScreen(screen:string):screen is keyof typeof newsObjects {
 return Object.prototype.hasOwnProperty.call(newsObjects,screen);
}
const newsPath=(path:string)=>Object.values(newsObjects).some(value=>value===path);
export function safePath(path:string){return newsPath(path)||/^(?:(?:nas-v036\/)?generations\/[A-Za-z0-9_-]{1,64}\/)?(?:(?:etfs_latest|market_chips_latest)\.json|daily\/(?:TWSE|TPEx)\/(?:00|[1-9]\d)\.json)$/.test(path)||/^fundamentals\/(?:TWSE|TPEx)\/[1-9]\d\.json$/.test(path)||/^(?:fundamentals_summary\.json|latest\.json|nas-v036\/(?:latest\.json|manifests\/[A-Za-z0-9_-]{1,64}\.json)|(?:nas-v036\/)?generations\/[A-Za-z0-9_-]{1,64}\/(?:(?:institutional_latest|market_latest|sectors_latest|minutes_latest|premarket_latest|fundamentals_latest)\.json|(?:institutional|minutes)\/(?:TWSE|TPEx)\/[1-9]\d\.json)|(?:institutional_latest|market_latest|sectors_latest|minutes_latest|premarket_latest|fundamentals_latest)\.json|(?:institutional|minutes)\/(?:TWSE|TPEx)\/[1-9]\d\.json)$/.test(path);}
const groups:Group[]=['foreign','trust','dealer','total'];
const encoder=new TextEncoder();
const hex=(b:ArrayBuffer)=>Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,'0')).join('');
export const nasHash=async(b:Uint8Array)=>hex(await crypto.subtle.digest('SHA-256',
 b.buffer instanceof ArrayBuffer?b as Uint8Array<ArrayBuffer>:new Uint8Array(b)));
async function hmac(key:Uint8Array,text:string){return new Uint8Array(await crypto.subtle.sign('HMAC',await crypto.subtle.importKey('raw',new Uint8Array(key).buffer,{name:'HMAC',hash:'SHA-256'},false,['sign']),encoder.encode(text)));}
export const nasR2Configured=(e:Record<string,unknown>)=>!!(e.STOCK_LENS_R2&&typeof (e.STOCK_LENS_R2 as any).get==='function')||!!(e.R2_ACCESS_KEY_ID&&e.R2_SECRET_ACCESS_KEY);
type ObjectReadOptions={method?:'GET'|'HEAD';onResponse?:(path:string,response:Response)=>void;selectBody?:(body:ReadableStream<Uint8Array>)=>Promise<Uint8Array>};
function maxObjectBytes(path:string){
 const name=path.split('/').at(-1);
 if(path===newsObjects['earnings-calls'])return 8_000_000;
 if(newsPath(path))return 2_000_000;
 if(name==='market_chips_latest.json'||name==='premarket_latest.json')return 256_000;
 return name==='fundamentals_latest.json'?18_000_000:4_000_000;
}
const EDGE_MAX_BYTES=512_000;
async function bindingResponse(binding:any,path:string,head:boolean){
 const object=await (head?binding.head(path):binding.get(path));
 if(!object)throw new NasReaderError('R2_NOT_FOUND',path,404);
 if(!Number.isSafeInteger(object.size)||object.size<0||object.size>maxObjectBytes(path))throw new NasReaderError('R2_SIZE_LIMIT',path,200);
 const headers=new Headers({'Content-Type':'application/json','Content-Length':String(object.size)});
 if(object.uploaded)headers.set('Last-Modified',new Date(object.uploaded).toUTCString());
 if(object.httpEtag)headers.set('ETag',object.httpEtag);
 return new Response(head?null:object.body,{headers});
}
function edgeObject(path:string,config:{account:string;bucket:string},mode:unknown,cacheAlias:boolean){
 const immutable=/^(?:nas-v036\/)?generations\//.test(path)||path.startsWith('nas-v036/manifests/');
 const alias=newsPath(path)||/^(?:fundamentals|minutes)\//.test(path);
 if(!immutable&&!(cacheAlias&&alias))return;
 if(mode!=='locked'&&mode!=='unlocked')return;
 const cache=(globalThis.caches as CacheStorage&{default?:Cache}|undefined)?.default;
 if(cache)return {cache,ttl:immutable?120:60,key:`https://stock-lens-${mode}-jacky.pages.dev/__nas-object-v1/${config.account}/${config.bucket}/${path}`};
}
async function readObjectBody(path:string,response:Response,options:ObjectReadOptions){
 const body=response.body;
 if(!body)throw new NasReaderError('R2_BODY_EMPTY',path,response.status);
 const limit=maxObjectBytes(path),header=response.headers.get('Content-Length');
 const length=header!==null&&!response.headers.has('Content-Encoding')?Number(header):null;
 if(length!==null&&(!Number.isSafeInteger(length)||length<0||length>limit)){
  await body.cancel().catch(()=>{});
  throw new NasReaderError('R2_SIZE_LIMIT',path,response.status);
 }
 if(options.selectBody){
  if(length!==null)return options.selectBody(body);
  let read=0;
  return options.selectBody(body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
   transform(chunk,stream){
    read+=chunk.length;
    if(read>limit)throw new NasReaderError('R2_SIZE_LIMIT',path,response.status);
    stream.enqueue(chunk);
   },
  })));
 }
 const reader=body.getReader(),buffer=length===null?null:new Uint8Array(length);
 const chunks:Uint8Array[]=[];
 let size=0;
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   const offset=size;
   size+=value.length;
   if(size>limit)throw new NasReaderError('R2_SIZE_LIMIT',path,response.status);
   if(buffer){
    if(size>buffer.length)throw new NasReaderError('R2_SIZE_MISMATCH',path,response.status);
    buffer.set(value,offset);
   }else chunks.push(value);
  }
 }finally{await reader.cancel().catch(()=>{});}
 if(buffer){
  if(size!==buffer.length)throw new NasReaderError('R2_SIZE_MISMATCH',path,response.status);
  return buffer;
 }
 const bytes=new Uint8Array(size);
 let offset=0;
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 return bytes;
}
async function consumeObject(path:string,response:Response,options:ObjectReadOptions,edge?:ReturnType<typeof edgeObject>){
 options.onResponse?.(path,response);
 if(options.method==='HEAD')return new Uint8Array();
 // Keep the stream tee bounded even if the edge cache drains more slowly.
 const length=Number(response.headers.get('Content-Length'));
 if(edge&&length>0&&length<=EDGE_MAX_BYTES&&!response.headers.has('Content-Encoding')){
  const copy=response.clone(),headers=new Headers(copy.headers);
  headers.set('Cache-Control',`public, max-age=${edge.ttl}`);
  const write=edge.cache.put(edge.key,new Response(copy.body,{headers})).catch(()=>{});
  const bytes=await readObjectBody(path,response,options);
  await write;
  return bytes;
 }
 return readObjectBody(path,response,options);
}
/** Server-only S3 GET: no public bucket, redirects, query credentials or writes. */
export function createNasObjectReader(config:{account:string;bucket:string;accessKey:string;secretKey:string},transport:typeof fetch=fetch,options:ObjectReadOptions&{timeoutMs?:number;listManifests?:boolean;cacheAlias?:boolean}={}){
 if(!/^[a-f0-9]{32}$/.test(config.account)||!/^[a-z0-9-]{3,63}$/.test(config.bucket))throw Error('NAS_R2_CONFIG_INVALID');
 return async(path:string)=>{
  if(options.listManifests?path!=='':!safePath(path))throw new NasReaderError('R2_PATH_INVALID','');
  const env=marketReaderEnvironment(),binding=env.STOCK_LENS_R2 as any,head=options.method==='HEAD';
  const edge=head||options.selectBody||options.listManifests?undefined:
   edgeObject(path,config,env.STOCK_LENS_MODE,options.cacheAlias===true);
  const cached=await edge?.cache.match(edge.key).catch(()=>undefined);
  if(cached)return consumeObject(path,cached,options);
  if(binding&&typeof binding.get==='function'){
   if(options.listManifests){const listing=await binding.list({prefix:'nas-v036/manifests/',limit:1000});return encoder.encode('<ListBucketResult>'+listing.objects.filter((o:any)=>/^nas-v036\/manifests\/[A-Za-z0-9_-]{1,64}\.json$/.test(o.key)).map((o:any)=>'<Contents><Key>'+o.key+'</Key><LastModified>'+new Date(o.uploaded).toISOString()+'</LastModified></Contents>').join('')+'</ListBucketResult>');}
   let timer:ReturnType<typeof setTimeout>|undefined;
   const read=async()=>consumeObject(path,await bindingResponse(binding,path,head),options,edge);
   try{return await Promise.race([read(),new Promise<Uint8Array>((_,reject)=>{timer=setTimeout(()=>reject(new NasReaderError('R2_TIMEOUT',path)),options.timeoutMs??6000);})]);}
   finally{clearTimeout(timer);}
  }
  const response=await signedObjectResponse(path,config,transport,options);
  return consumeObject(path,response,options,edge);
 };
}
type NasObjectConfig={account:string;bucket:string;accessKey:string;secretKey:string};
async function signedObjectResponse(path:string,config:NasObjectConfig,transport:typeof fetch,
 options:ObjectReadOptions&{timeoutMs?:number;listManifests?:boolean}={}) {
  const url=new URL(`https://${config.account}.r2.cloudflarestorage.com/${config.bucket}/${path}`),stamp=new Date().toISOString().replace(/[:-]|\.\d{3}/g,''),date=stamp.slice(0,8),scope=`${date}/auto/s3/aws4_request`,empty=await nasHash(new Uint8Array());
  const query=options.listManifests?'list-type=2&max-keys=1000&prefix=nas-v036%2Fmanifests%2F':'';if(query)url.search=query;
  const method=options.method??'GET';
  const headers=`host:${url.host}\nx-amz-content-sha256:${empty}\nx-amz-date:${stamp}\n`,signed='host;x-amz-content-sha256;x-amz-date',canonical=`${method}\n${url.pathname}\n${query}\n${headers}\n${signed}\n${empty}`;
  const kd=await hmac(encoder.encode('AWS4'+config.secretKey),date),kr=await hmac(kd,'auto'),ks=await hmac(kr,'s3'),key=await hmac(ks,'aws4_request'),signature=hex((await hmac(key,`AWS4-HMAC-SHA256\n${stamp}\n${scope}\n${await nasHash(encoder.encode(canonical))}`)).buffer as ArrayBuffer);
  const response=await transport(url,{method,cache:'no-store',redirect:'manual',signal:AbortSignal.timeout(options.timeoutMs??5000),headers:{'x-amz-date':stamp,'x-amz-content-sha256':empty,Authorization:`AWS4-HMAC-SHA256 Credential=${config.accessKey}/${scope}, SignedHeaders=${signed}, Signature=${signature}`}});
  if(!response.ok){options.onResponse?.(path,response);await response.body?.cancel().catch(()=>{});throw new NasReaderError(response.status===404?'R2_NOT_FOUND':response.status===403?'R2_FORBIDDEN':response.status===429?'R2_RATE_LIMITED':'R2_HTTP_'+response.status,path,response.status);}
  return response;
}
function newsReaderConfig(env:ReturnType<typeof marketReaderEnvironment>):NasObjectConfig {
 return {account:'f3daff96c8ef17ca3dc70c3ef051546e',bucket:'stock-lens-private',
  accessKey:String(env.R2_ACCESS_KEY_ID||''),secretKey:String(env.R2_SECRET_ACCESS_KEY||'')};
}
/** Called only after site identity and, for Locked Pages, member admission. */
export async function publishedNewsResponse(screen:keyof typeof newsObjects){
 const path=newsObjects[screen],env=marketReaderEnvironment(),config=newsReaderConfig(env);
 if(!nasR2Configured(env))return Response.json({errorCode:'NEWS_NOT_AVAILABLE'},{status:503,headers:{'Cache-Control':'private, no-store'}});
 try{
  const edge=edgeObject(path,config,env.STOCK_LENS_MODE,true);
  let response=await edge?.cache.match(edge.key).catch(()=>undefined);
  const hit=!!response;
  if(!response){
   if(env.STOCK_LENS_R2){
    let timer:ReturnType<typeof setTimeout>|undefined;
    const timeout=new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new NasReaderError('R2_TIMEOUT',path)),5000);});
    try{response=await Promise.race([bindingResponse(env.STOCK_LENS_R2,path,false),timeout]);}
    finally{clearTimeout(timer);}
   }else response=await signedObjectResponse(path,config,fetch);
  }
  const length=Number(response.headers.get('Content-Length'));
  if(!response.body||!Number.isSafeInteger(length)||length<1||length>maxObjectBytes(path)){
   await response.body?.cancel().catch(()=>{});
   throw new NasReaderError('R2_SIZE_LIMIT',path);
  }
  const headers=new Headers({'Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store'});
  const etag=response.headers.get('ETag');
  if(etag)headers.set('ETag',etag);
  if(edge&&!hit&&!response.headers.has('Content-Encoding')){
   const copy=response.clone();
   const cacheHeaders=new Headers(headers);
   cacheHeaders.set('Cache-Control',`public, max-age=${edge.ttl}`);
   cacheHeaders.set('Content-Length',String(length));
   const write=edge.cache.put(edge.key,new Response(copy.body,{headers:cacheHeaders})).catch(()=>{});
   try{waitUntil(write);}catch{await write;}
  }
  return new Response(response.body,{headers});
 }catch(error){
  return Response.json({errorCode:'NEWS_NOT_AVAILABLE'},{status:error instanceof NasReaderError&&error.httpStatus===404?404:503,headers:{'Cache-Control':'private, no-store'}});
 }
}
const fail=():never=>{throw Error('NAS_INSTITUTIONAL_CONTRACT_INVALID');};
export function publishedMarginEstimate(value:StockMarginEstimate|undefined,market:string,calendar:string[]){
 if(!value||value.loanRatio!==(market==='TWSE'?.60:.50)||!calendar.includes(value.tradeDate)||
  !Number.isSafeInteger(value.marginBalance)||value.marginBalance<0||!Array.isArray(value.history)||
  value.history.length<1||value.history.length>30)return undefined;
 const positive=(number:unknown)=>typeof number==='number'&&Number.isFinite(number)&&number>0;
 const ratio=(number:unknown)=>typeof number==='number'&&Number.isFinite(number)&&number>=0;
 const expected=calendar.slice(Math.max(0,calendar.indexOf(value.tradeDate)-value.history.length+1),calendar.indexOf(value.tradeDate)+1);
 if(!value.history.every((row,i)=>Array.isArray(row)&&row.length===3&&row[0]===expected[i]&&
   (row[1]===null?row[2]===null:positive(row[1])&&ratio(row[2]))))return undefined;
 const [date,cost,maintenance]=value.history.at(-1)!;
 if(date!==value.tradeDate||cost!==value.estMarginCost||maintenance!==value.estMaintenance||
  value.marginBalance===0&&cost!==null)return undefined;
 return value;
}
/** Validate the selected stock against daily shares AND the NAS computed periods. */
export function normalizeNasInstitutional(index:NasIndex,shard:NasShard,symbol:string,market:string,generation:string){
 const m=market==='上市'?'TWSE':market==='上櫃'?'TPEx':fail(),target=index.targetTradeDate,latest=index.expectedDatesByMarket?.[m]?.at(-1)||'';
 if(!/^\d{4}$/.test(symbol)||index.documentType!=='institutional-index'||shard.documentType!=='institutional-shard'||index.generationId!==generation||shard.generationId!==generation||shard.targetTradeDate!==target||!validDate(target)||!validDate(latest)||latest>target||target>latestCompletedDate()||shard.market!==m||shard.prefix!==symbol.slice(0,2)||index.unit!=='shares'||shard.unit!=='shares'||!Array.isArray(shard.stocks)||shard.count!==shard.stocks.length)fail();
 const rows=shard.stocks.filter((r)=>r.symbol===symbol&&r.market===m);if(rows.length!==1)fail();const stock=rows[0],calendar=index.expectedDatesByMarket?.[m];
 if(!Array.isArray(calendar)||calendar.length>60||!calendar.length||calendar.some((d:string,i:number)=>!validDate(d)||d>latest||(i&&d<=calendar[i-1]))||calendar.at(-1)!==latest||!Array.isArray(stock.daily)||stock.daily.length>60)fail();
 const seen=new Set<string>(),source='NAS R2 / '+m+' official institutional';
 const days=stock.daily.map((r)=>{if(r.symbol!==symbol||!calendar.includes(r.date)||seen.has(r.date)||r.unit!=='shares'||!groups.every(k=>Number.isSafeInteger(r[k]))||r.foreign+r.trust+r.dealer!==r.total)fail();seen.add(r.date);const proof=index.reportProofs?.[m]?.[r.date];if(!proof?.rawVerified||!proof.source||!(/^[a-f0-9]{64}$/.test(proof.rawHash)))fail();return {...r,id:symbol,market,source,fetchedAt:index.generatedAt,institutionalBasis:r.basis||m+'-NAS-shares'};}).sort((a,b)=>a.date.localeCompare(b.date));
 const pendingDates=[...(index.calendarUnresolvedClosures||[]).filter(r=>r.market===m).map(r=>r.date),...(stock.calendarEvidencePendingDates||[])];if(days.some(r=>pendingDates.includes(r.date)))fail();const calendarVerified=true;
 const windows=institutionalPeriods(days,calendar,latest,calendarVerified);
 if(!Array.isArray(stock.periods))fail();for(const n of [3,5,10,20,30,60]){const p=stock.periods.filter((p)=>p.period===n);if(p.length!==1)fail();const sum=days.filter((r)=>calendar.slice(-n).includes(r.date));if(p[0].availableDays!==sum.length||p[0].complete&&(!calendarVerified||sum.length!==n||calendar.length<n))fail();for(const k of groups)if(p[0][k]!==null&&p[0][k]!==sum.reduce((a:number,r)=>a+r[k],0))fail();}
 const marginEstimate=publishedMarginEstimate(stock.marginEstimate,m,calendar);
 const marginAvailability=marginEstimate?'published':stock.marginEstimate==null?'missing':'invalid';
 const missingDates=calendar.filter((d:string)=>!seen.has(d));return {symbol,market,days,marginEstimate,marginAvailability,calendarDates:calendar as string[],calendarVerified,calendarBasis:'NAS official market calendar',windows,missingDates,complete:calendarVerified&&calendar.length===60&&!missingDates.length,source,sourceError:null,requestedThrough:latest,asOf:latest,historicalFallback:latest<latestCompletedDate(),unit:'shares',persisted:false,generationId:generation};
}
type NasCommit={generationId:string;targetTradeDate:string;files:Record<string,FileInfo>};
type NasRead=(path:string)=>Promise<Uint8Array>;
const parseNasJson=<T>(bytes:Uint8Array)=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)) as T;
export async function readNasCommit(read:NasRead):Promise<NasCommit|null>{
 let bytes:Uint8Array;
 try{bytes=await read('latest.json');}
 catch(error){
  if((error as NasReaderError)?.httpStatus===404||['R2_NOT_FOUND','NOT_FOUND','ENOENT'].includes((error as Error)?.message))return null;
  throw error;
 }
 const manifest=parseNasJson<NasCommit>(bytes);
 if(!/^[A-Za-z0-9_-]{1,64}$/.test(manifest?.generationId)||!validDate(manifest.targetTradeDate)||!manifest.files?.['institutional_latest.json'])
  throw new NasReaderError('R2_EXPORT_POINTER_INVALID','latest.json');
 return manifest;
}
export async function readNasCommitFile<T>(read:NasRead,manifest:NasCommit,name:string){
 const info=manifest.files[name],relative=`generations/${manifest.generationId}/${name}`;
 if(!info||![relative,'nas-v036/'+relative].includes(info.path)||!safePath(info.path)||
  !Number.isSafeInteger(info.bytes)||info.bytes<1||!/^[a-f0-9]{64}$/.test(info.sha256))
  throw new NasReaderError('R2_EXPORT_FILE_MAPPING_INVALID',name);
 const bytes=await read(info.path);
 if(bytes.length!==info.bytes||await nasHash(bytes)!==info.sha256)throw new NasReaderError('R2_HASH_MISMATCH',info.path);
 const doc=parseNasJson<T&{generationId?:string;targetTradeDate?:string}>(bytes);
 if(doc.generationId!==manifest.generationId||doc.targetTradeDate!==manifest.targetTradeDate)
  throw new NasReaderError('R2_EXPORT_GENERATION_MISMATCH',info.path);
 return doc;
}

/** Index maps choose the stock shard. Never guess a full-symbol filename. */
export async function readNasInstitutionalWith(read:(path:string)=>Promise<Uint8Array>,symbol:string,market:string){
 const m=market==='上市'?'TWSE':market==='上櫃'?'TPEx':null;
 if(!m||!/^\d{4}$/.test(symbol))throw new NasReaderError('R2_STOCK_IDENTITY_INVALID','');
 const prefix=symbol.slice(0,2),attempts:NasReadAttempt[]=[];
 const diagnostic=(error:unknown,path:string)=>error instanceof NasReaderError?error:new NasReaderError(error instanceof Error&&/^(?:AbortError|TimeoutError)$/.test(error.name)?'R2_TIMEOUT':error instanceof Error&&/^[A-Z][A-Z0-9_]+$/.test(error.message)?error.message:'R2_NETWORK_OR_PARSE_ERROR',path,(error as {httpStatus?:number})?.httpStatus??null);
 const readBytes=async(path:string)=>{if(!safePath(path))throw new NasReaderError('R2_PATH_INVALID','');try{const value=await read(path);attempts.push({path,errorCode:null,httpStatus:200});return value;}catch(error){const failure=diagnostic(error,path);attempts.push({path,errorCode:failure.code,httpStatus:failure.httpStatus});throw failure;}};
 const checked=async<T>(path:string,hash?:string,bytes?:number)=>{
  const body=await readBytes(path);
  if(hash!==undefined&&(!/^[a-f0-9]{64}$/.test(hash)||await nasHash(body)!==hash)||bytes!==undefined&&body.length!==bytes)throw new NasReaderError('R2_HASH_MISMATCH',path,200);
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body)) as T;}catch{throw new NasReaderError('R2_JSON_INVALID',path,200);}
 };
 const entryFor=(index:NasIndex,indexPath='institutional_latest.json')=>{const entries=index.shards?.filter(r=>r.market===m&&r.prefix===prefix);if(!entries||entries.length!==1)throw new NasReaderError('R2_SHARD_MAPPING_MISSING',indexPath,200);const entry=entries[0];if(!/^[a-f0-9]{64}$/.test(entry.sha256)||!Number.isSafeInteger(entry.bytes)||entry.bytes<1||!safePath(entry.path))throw new NasReaderError('R2_SHARD_MAPPING_INVALID',indexPath,200);return entry;};
 const verifyShard=(index:NasIndex,entry:FileInfo,generation:string)=>{const suffix=`institutional/${m}/${prefix}.json`;if(![suffix,`generations/${generation}/${suffix}`,`nas-v036/generations/${generation}/${suffix}`].includes(entry.path))throw new NasReaderError('R2_SHARD_IDENTITY_PATH_MISMATCH',entry.path,200);};
 const finish=(index:NasIndex,shard:NasShard,generation:string,path:string)=>{try{return {...normalizeNasInstitutional(index,shard,symbol,market,generation),r2Diagnostic:{symbol,market:m,path,errorCode:null,httpStatus:200,attempts:[...attempts],generationId:generation}};}catch(error){throw diagnostic(error,path);}};
 const readRoot=async()=>{
  const committed=await readNasCommit(readBytes);
  if(committed){
   const index=await readNasCommitFile<NasIndex>(readBytes,committed,'institutional_latest.json');
   const entry=entryFor(index),name=`institutional/${m}/${prefix}.json`,info=committed.files[name];
   if(!info||info.path!==entry.path||info.sha256!==entry.sha256||info.bytes!==entry.bytes)
    throw new NasReaderError('R2_SHARD_MANIFEST_MISMATCH',name);
   return finish(index,await readNasCommitFile<NasShard>(readBytes,committed,name),committed.generationId,info.path);
  }
  const index=await checked<NasIndex>('institutional_latest.json'),gen=index.generationId;
  if(!/^[A-Za-z0-9_-]{1,64}$/.test(gen))throw new NasReaderError('R2_GENERATION_INVALID','institutional_latest.json',200);
  const entry=entryFor(index);verifyShard(index,entry,gen);
  // Prefer the NAS root shard; every alias must match this index's SHA and generation.
  const alias=`institutional/${m}/${prefix}.json`,relative=`generations/${gen}/${alias}`;
  const aliases=[...new Set([entry.path,relative,'nas-v036/'+relative,alias])];let failure:NasReaderError|undefined;
  for(const path of aliases)try{return finish(index,await checked<NasShard>(path,entry.sha256,entry.bytes),gen,path);}catch(error){const e=diagnostic(error,path);if(e.httpStatus===403||e.httpStatus===429)throw e;if(!failure||failure.httpStatus===404&&e.httpStatus!==404)failure=e;}
  throw failure||new NasReaderError('R2_NOT_FOUND',entry.path,404);
 };
 let last:NasReaderError|undefined,rootFailure:NasReaderError|undefined;
 try{
  try{return await readRoot();}catch(error){rootFailure=diagnostic(error,'institutional_latest.json');if(rootFailure.httpStatus===403||rootFailure.httpStatus===429)throw rootFailure;}
  let catalog:{schemaVersion:string;namespace:string;releases:Descriptor[]};
  try{catalog=await checked('nas-v036/latest.json');}catch(error){const e=diagnostic(error,'nas-v036/latest.json');if(e.httpStatus!==404)throw e;throw rootFailure||e;}
  if(catalog){
   if(catalog.schemaVersion!=='nas-cloud-sync-v1'||catalog.namespace!=='nas-v036'||!Array.isArray(catalog.releases)||!catalog.releases.length)throw new NasReaderError('R2_CATALOG_INVALID','nas-v036/latest.json',200);
   for(const release of catalog.releases.slice(0,3))try{
    const gen=release.generationId;if(!/^[A-Za-z0-9_-]{1,64}$/.test(gen)||release.path!==`nas-v036/manifests/${gen}.json`)throw new NasReaderError('R2_MANIFEST_PATH_INVALID','nas-v036/latest.json',200);
    const manifest=await checked<Manifest>(release.path,release.sha256);
    if(manifest.generationId!==gen||manifest.targetTradeDate!==release.targetTradeDate||manifest.quality?.dailyMarketPublishable!==true)throw new NasReaderError('R2_MANIFEST_INVALID',release.path,200);
    const idx=manifest.files?.['institutional_latest.json'];if(!idx||!Number.isSafeInteger(idx.bytes)||idx.bytes<1||![`generations/${gen}/institutional_latest.json`,`nas-v036/generations/${gen}/institutional_latest.json`].includes(idx.path))throw new NasReaderError('R2_INDEX_MAPPING_INVALID',release.path,200);
    const indexPath=idx.path.startsWith('nas-v036/')?idx.path:'nas-v036/'+idx.path,index=await checked<NasIndex>(indexPath,idx.sha256,idx.bytes),entry=entryFor(index,indexPath);verifyShard(index,entry,gen);
    const info=Object.values(manifest.files).find(info=>info.path===entry.path||info.path.replace(/^nas-v036\//,'')===entry.path.replace(/^nas-v036\//,''));
    if(!info||info.sha256!==entry.sha256||info.bytes!==entry.bytes)throw new NasReaderError('R2_SHARD_MANIFEST_MISMATCH',indexPath,200);
    const shardPath=entry.path.startsWith('nas-v036/')?entry.path:'nas-v036/'+entry.path;
    return finish(index,await checked<NasShard>(shardPath,entry.sha256,entry.bytes),gen,shardPath);
   }catch(error){last=diagnostic(error,release.path);if(last.httpStatus===403||last.httpStatus===429)throw last;}
   // Independent versioned manifests remain hash-verified fallback when root exports are incomplete.
   throw last||new NasReaderError('R2_NO_VERIFIED_RELEASE','nas-v036/latest.json');
  }
  throw rootFailure||new NasReaderError('R2_NO_VERIFIED_RELEASE','institutional_latest.json');
 }catch(error){const failure=diagnostic(error,'');failure.attempts=attempts.slice(-20);throw failure;}
}
export async function nasInstitutional(symbol:string,market:string){
 const e=marketReaderEnvironment();if(!nasR2Configured(e)){recordNasRead({symbol,market:market==='上櫃'?'TPEx':'TWSE',path:'',errorCode:'R2_CREDENTIALS_MISSING',httpStatus:null,attempts:[]});return null;}
 const read=createNasObjectReader({account:'f3daff96c8ef17ca3dc70c3ef051546e',bucket:'stock-lens-private',accessKey:String(e.R2_ACCESS_KEY_ID),secretKey:String(e.R2_SECRET_ACCESS_KEY)}),deadline=Date.now()+12000;
 try{const result=await readNasInstitutionalWith(path=>{if(Date.now()>=deadline)throw new NasReaderError('R2_TIME_BUDGET',path);return read(path);},symbol,market);recordNasRead(result.r2Diagnostic);console.info(JSON.stringify({event:'nas_institutional_read',symbol,market,path:result.r2Diagnostic.path,generationId:result.generationId,records:result.days.length,through:result.asOf,complete:result.complete,periods:result.windows.filter(p=>p.period!==1).map(p=>({period:p.period,availableDays:p.availableDays,complete:p.complete})),persisted:false}));return result;}catch(error){const failure=error instanceof NasReaderError?error:new NasReaderError('R2_NETWORK_OR_PARSE_ERROR','');const detail={symbol,market:market==='上櫃'?'TPEx':'TWSE',path:failure.path,errorCode:failure.code,httpStatus:failure.httpStatus,attempts:failure.attempts};recordNasRead(detail);console.warn(JSON.stringify({event:'nas_institutional_unavailable',...detail,persisted:false}));throw failure;}
}

/** Existing status route checks one real stock, bounded and shared for five minutes. */
let readiness:{at:number;task:Promise<{symbol:string;status:string;records:number;through:string|null;path:string|null;errorCode:string|null}>}|undefined;
export function nasInstitutionalReadiness(){
 if(readiness&&Date.now()-readiness.at<300000)return readiness.task;
 const task=nasInstitutional('3324','上櫃').then(result=>{const status={symbol:'3324',status:result?(result.days.length?(result.complete?'verified':'partial'):'unavailable'):'unconfigured',records:result?.days.length||0,through:result?.asOf||null,path:result?.r2Diagnostic.path||null,errorCode:result?null:'R2_CREDENTIALS_MISSING'};console.info(JSON.stringify({event:'nas_r2_readiness',...status,persisted:false}));return status;},error=>{const status={symbol:'3324',status:'unavailable',records:0,through:null,path:error instanceof NasReaderError?error.path:null,errorCode:error instanceof NasReaderError?error.code:'R2_READ_FAILED'};console.warn(JSON.stringify({event:'nas_r2_readiness',...status,persisted:false}));return status;});readiness={at:Date.now(),task};return task;
}

/** Select individual object rows from named arrays/maps, retaining only the
 * current row and the matches rather than buffering the published document. */
export async function selectNasRows(body:ReadableStream<Uint8Array>,selectors:Record<string,(raw:string,key:string)=>unknown>){
 const reader=body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 const fields=new Set(Object.keys(selectors)),result:Record<string,unknown>={};
 const marker=new RegExp('"('+[...fields].join('|')+')"\\s*:\\s*([\\[{])');
 const tokens=/"(?:[^"\\]|\\.)*(?:"|\\?$)|[{}\[\]]/gs;
 const flatRow=/\{(?:[^{}"\[\]]|"(?:[^"\\]|\\.)*")*\}/sy;
 let buffer='',field='',closing='',key='',offset=0,start=0,depth=0,bytes=0;
 try{
  while(fields.size){
   const {value,done}=await reader.read();if(done)break;
   bytes+=value.byteLength;if(bytes>4_000_000)throw Error('R2_SIZE_LIMIT');
   buffer+=decoder.decode(value,{stream:true});
   while(fields.size){
    if(!field){
     const match=marker.exec(buffer);
     if(!match){buffer=buffer.slice(-128);break;}
     buffer=buffer.slice(match.index+match[0].length);
     if(!fields.has(match[1]))continue;
     field=match[1];closing=match[2]==='['?']':'}';key='';offset=0;
    }
    tokens.lastIndex=offset;
    for(let token=tokens.exec(buffer);token;token=tokens.exec(buffer)){
     const char=token[0][0];
     if(char==='"'){
      if(!/(?:^|[^\\])(?:\\\\)*"$/.test(token[0].slice(1)))break;
      if(depth===0&&closing==='}')key=token[0];
     }else if(depth===0&&char===closing){
      fields.delete(field);field='';offset=tokens.lastIndex;break;
     }else{
      if(depth===0){
       if(char!=='{')throw Error('R2_ROW_INVALID');
       start=token.index;
       flatRow.lastIndex=start;
       if(flatRow.test(buffer))tokens.lastIndex=flatRow.lastIndex-1;
      }
      if(char==='{'||char==='[')depth++;
      else depth--;
      if(depth===0){
       const match=selectors[field](buffer.slice(start,tokens.lastIndex),key);
       if(match!=null){result[field]=match;fields.delete(field);field='';offset=tokens.lastIndex;break;}
      }
     }
     offset=tokens.lastIndex;
    }
    const consumed=depth?start:offset;
    buffer=buffer.slice(consumed);offset-=consumed;start=0;
    if(!field)continue;
    if(buffer.length>65_536)throw Error('R2_ROW_SIZE_LIMIT');
    break;
   }
  }
  return encoder.encode(JSON.stringify(result));
 }finally{void reader.cancel().catch(()=>{});}
}
