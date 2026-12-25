import {createNasObjectReader,nasR2Configured,nasHash,selectNasRows} from './nas-institutional-reader';
import {marketReaderEnvironment} from './site-mode';
import {assertIntradayPublication,aggregatePublished15To60,publishedNativeHour,publishedMinuteRows,doubleBurger,doubleBurgerFrames} from './intraday-candles';
import type {ScreenMetric} from './smart-stock-screen';
const cache=new Map<string,{at:number;bytes:number;value:any}>(),pending=new Map<string,Promise<any>>();
function reader(selectBody?:(body:ReadableStream<Uint8Array>)=>Promise<Uint8Array>,cacheAlias=false){const e=marketReaderEnvironment();if(!nasR2Configured(e))return null;return createNasObjectReader({account:'f3daff96c8ef17ca3dc70c3ef051546e',bucket:'stock-lens-private',accessKey:String(e.R2_ACCESS_KEY_ID||''),secretKey:String(e.R2_SECRET_ACCESS_KEY||'')},fetch,{timeoutMs:2500,selectBody,cacheAlias});}
const minuteCacheLimit=3_000_000;
let minuteCacheBytes=0;
function rememberDocument(key:string,value:any,bytes:number){
 const old=cache.get(key);
 if(old){minuteCacheBytes-=old.bytes;cache.delete(key);}
 if(bytes>minuteCacheLimit)return;
 while(cache.size&&(cache.size>=32||minuteCacheBytes+bytes>minuteCacheLimit)){
  const first=cache.keys().next().value!;
  minuteCacheBytes-=cache.get(first)!.bytes;
  cache.delete(first);
 }
 cache.set(key,{at:Date.now(),bytes,value});
 minuteCacheBytes+=bytes;
}
async function document(path:string,fresh=false,proof?:any){
 const key=path+':'+(proof?.sha256||'')+':'+(proof?.bytes||'');
 const hit=cache.get(key);
 if(!fresh&&hit&&Date.now()-hit.at<60_000&&(!hit.value||!proof?.generationId||hit.value.generationId===proof.generationId))return hit.value;
 const current=pending.get(key);if(current)return current;
 const read=reader(undefined,!fresh);if(!read)return null;
 const task=(async()=>{
  let raw:Uint8Array;
  try{raw=await read(path);}catch(e){
   if((e as any)?.httpStatus===404){rememberDocument(key,null,0);return null;}
   throw e;
  }
  if(proof?.sha256&&await nasHash(raw)!==proof.sha256||proof?.bytes&&raw.length!==proof.bytes)throw Error('R2_MINUTES_HASH_MISMATCH');
  const value=JSON.parse(new TextDecoder().decode(raw));
  rememberDocument(key,value,raw.length);
  return value;
 })().finally(()=>pending.delete(key));
 pending.set(key,task);
 return task;
}
function normalize(stock:any,market:string,symbol:string){
 const label=market==='TPEx'||market==='上櫃'?'上櫃':'上市';
 const saved=[stock.fifteen,stock.minutes15,stock.intervals?.['15'],stock.snapshots?.['15'],stock.intervalMinutes===15?stock:null].find(s=>s?.bars?.length);
 if(saved?.validation?.valid)try{assertIntradayPublication(saved);if(saved.symbol!==symbol||saved.market!==label)throw Error('R2_MINUTES_IDENTITY_MISMATCH');return {...saved,sourceLabel:'NAS R2 · '+(saved.sourceLabel||'15分K')};}catch{}
 const rows=stock.bars15||stock.minutes15?.bars||stock.minutes?.['15']?.bars||stock.minutes?.['15']||stock.intervals?.['15']?.bars||stock.intervals?.['15']||stock.bars||stock.rows;
 if(!Array.isArray(rows)||stock.intervalMinutes&&stock.intervalMinutes!==15||stock.unit&&stock.unit!=='shares')return null;
 const now=Date.now(),fine=rows.filter((b:any)=>['open','high','low','close','volume'].every(k=>b[k]!==null&&b[k]!==undefined&&String(b[k]).trim()!=='')&&!b.provisional&&b.completeness!=='partial').flatMap((b:any)=>{
  const epoch=Number(b.timestamp),time=b.startTime||b.time||(Number.isFinite(epoch)&&epoch>0?epoch*(epoch>=1e12?1:1000):b.date);
  const at=typeof time==='number'?time:Date.parse(time);
  if(!Number.isFinite(at)||at+15*60000>now||at%900000)return [];
  const [open,high,low,close,volume]=['open','high','low','close','volume'].map(key=>Number(b[key]));
  return [open,high,low,close,volume].every(Number.isFinite)&&low>0&&low<=Math.min(open,close)&&high>=Math.max(open,close)&&volume>=0?
   [{symbol,source:'nas-r2',startTime:new Date(at).toISOString(),open,high,low,close,volume}]:[];
 });
 if(!fine.length)return null;return publishedMinuteRows([...new Map<string,any>(fine.map((row:any)=>[row.startTime,row])).values()],symbol,label);
}
async function minuteIndex(fresh=false){
 let rootError:unknown;try{const root=await document('minutes_latest.json',fresh);if(root)return root;}catch(e){rootError=e;}
 try{const catalog=await document('nas-v036/latest.json',fresh);for(const ref of (catalog?.releases||[]).slice(0,3)){try{const manifest=await document(ref.path,fresh,{sha256:ref.sha256});if(manifest.generationId!==ref.generationId||manifest.quality?.dailyMarketPublishable!==true)continue;const file=manifest.files?.['minutes_latest.json'];if(!file)continue;const path=file.path.startsWith('nas-v036/')?file.path:'nas-v036/'+file.path,index=await document(path,fresh,file);return {...index,shards:(index.shards||[]).map((s:any)=>({...s,path:s.path.startsWith('nas-v036/')?s.path:'nas-v036/'+s.path}))};}catch{}}}catch(e){rootError=rootError||e;}if(rootError)throw rootError;return null;
}
type MinuteEntry={market:'TWSE'|'TPEx';prefix:string;path:string;sha256?:string;bytes?:number};
function entries(index:any):MinuteEntry[]{return (index?.shards||[]).map((e:any)=>{const market=e.market==='TPEx'||e.market==='上櫃'?'TPEx':e.market==='TWSE'||e.market==='上市'?'TWSE':null,prefix=String(e.prefix||e.path?.match(/\/(\d{2})\.json$/)?.[1]||'');if(!market||!/^\d{2}$/.test(prefix))throw Error('R2_MINUTES_SHARD_MAPPING_INVALID');return {...e,market,prefix,path:e.path||`minutes/${market}/${prefix}.json`};});}
function version(index:any){return String(index.generationId||index.generatedAt?.replace(/[^0-9]/g,'')||'');}
async function shardDocument(entry:any,index:any,fresh=false){
 const root=`minutes/${entry.market}/${entry.prefix}.json`,paths=[...new Set([entry.path,...(String(entry.path).startsWith('generations/')?['nas-v036/'+entry.path]:[]),root])];let failure:unknown;
 for(const path of paths)try{const shard=await document(path,fresh,{...entry,generationId:index?.generationId});if(!shard)continue;if(shard.market&&shard.market!==entry.market||shard.prefix&&String(shard.prefix)!==entry.prefix||index?.generationId&&shard.generationId&&index.generationId!==shard.generationId)throw Error('R2_MINUTES_SHARD_IDENTITY_MISMATCH');return {shard,path};}catch(e){failure=e;if((e as any)?.httpStatus!==404)throw e;}
 throw failure||Error('R2_MINUTE_SHARD_NOT_FOUND');
}
export async function r2PublishedIntraday(symbol:string,market:string,interval:15|60,fresh=false,tradeDate?:string){
 const m=market==='上櫃'||market==='TPEx'?'TPEx':'TWSE',prefix=symbol.slice(0,2);
 const directPath=`minutes/${m}/${prefix}.json`;
 function readStock(shard:any,path:string,index?:any){
  const stock=shard?.stocks?.find((s:any)=>String(s.symbol)===symbol&&(s.market===m||s.market===market||!s.market))||shard?.symbol===symbol&&shard;
  if(!stock)return null;
  const metadata=index||shard,generationId=metadata.generationId,generatedAt=metadata.generatedAt;
  const meta={sourceStatus:'nas-r2',targetTradeDate:metadata.targetTradeDate,generationId,generatedAt,minutesVersion:`${version(metadata)}:${generatedAt||''}`,r2Path:path};
  if(interval===60){
   const hour=stock.sixty||stock.minutes60||stock.intervals?.['60']||(stock.intervalMinutes===60?stock:null);
   if(hour?.bars?.length)try{assertIntradayPublication(hour);if(hour.symbol===symbol&&hour.market===(m==='TPEx'?'上櫃':'上市')&&hour.bars.some((bar:any)=>!bar.provisional&&bar.completeness==='complete'))return {...hour,...meta};}catch{}
   if(Array.isArray(stock.bars60)){
    const rows=stock.bars60.flatMap((bar:any)=>{
     if(!bar||bar.provisional||bar.completeness==='partial'||!Number.isFinite(bar.timestamp))return [];
     const at=new Date(bar.timestamp*(bar.timestamp<1e12?1000:1));
     return Number.isFinite(at.getTime())?[{...bar,symbol,source:'nas-60m-direct',startTime:at.toISOString()}]:[];
    });
    try{return {...publishedNativeHour(rows,symbol,m==='TPEx'?'上櫃':'上市','nas-60m-direct'),...meta};}catch{}
   }
  }
  const value=normalize(stock,m,symbol);
  return value&&(!tradeDate||value.dataDate===tradeDate)?{...(interval===60?aggregatePublished15To60(value):value),...meta}:null;
 }
 try{
  const shard=await document(directPath,fresh);
  if(shard){const result=readStock(shard,directPath);if(result)return result;}
 }catch{}
 // Read just this prefix's index descriptor. The embedded market-wide
 // screening summary is never decoded as JSON by this single-stock route.
 try{
  const read=reader(body=>selectNasRows(body,{shards:raw=>{
   if(!raw.includes(m)||!raw.includes(prefix))return;
   const entry=JSON.parse(raw);
   if(entry.market===m&&String(entry.prefix||entry.path?.match(/\/(\d{2})\.json$/)?.[1])===prefix&&
    typeof entry.path==='string'&&entry.path.endsWith('/'+directPath)&&/^[a-f0-9]{64}$/.test(entry.sha256)&&Number.isSafeInteger(entry.bytes)&&entry.bytes>0)return entry;
  }}));
  const descriptor=read?JSON.parse(new TextDecoder().decode(await read('minutes_latest.json'))).shards:null;
  if(descriptor){
   const {shard,path}=await shardDocument({...descriptor,market:m,prefix},null,fresh);
   const result=readStock(shard,path);
   if(result)return result;
  }
 }catch{}
 // The root index can contain the full-market screening summary. The
 // generation catalogue provides a bounded fallback when the root shard is absent.
 try{
  const catalog=await document('nas-v036/latest.json',fresh);
  for(const release of (catalog?.releases||[]).slice(0,3)){
   try{
    const manifest=await document(release.path,fresh,{sha256:release.sha256});
    if(manifest?.generationId!==release.generationId||manifest.quality?.dailyMarketPublishable!==true)continue;
    const proof=manifest.files?.[directPath];
    if(!proof||!proof.sha256||!proof.bytes)continue;
    const path=proof.path.startsWith('nas-v036/')?proof.path:'nas-v036/'+proof.path;
    if(path!==`nas-v036/generations/${release.generationId}/${directPath}`)continue;
    const result=readStock(await document(path,fresh,proof),path);
    if(result)return result;
   }catch{}
  }
  return null;
 }catch{return null;}
}
/** Index first, then bounded prefix pages. Partial markets and per-stock gaps are returned, never discarded. */
export async function r2MinuteScreen(fresh=false,cursor?:string,generation=''){
 if(!nasR2Configured(marketReaderEnvironment()))return {kind:'minutes',r2Available:false,readFailed:true,asOf:null,records:[],errors:[{errorCode:'R2_CREDENTIALS_MISSING'}]};
 let index:any;try{index=await minuteIndex(fresh);}catch(e){return {kind:'minutes',r2Available:false,readFailed:true,asOf:null,records:[],errors:[{errorCode:(e as Error).message||'R2_MINUTES_UNAVAILABLE'}]};}
 if(!index)return {kind:'minutes',r2Available:false,asOf:null,records:[],errors:[{errorCode:'R2_MINUTES_NOT_PUBLISHED'}]};
 if(index.documentType!=='minutes-index'||!Array.isArray(index.shards)||!index.targetTradeDate||!index.generatedAt)throw Error('R2_MINUTES_INDEX_INVALID');
 const list=entries(index),id=version(index),meta={kind:'minutes',r2Available:true,asOf:index.targetTradeDate,targetTradeDate:index.targetTradeDate,generatedAt:index.generatedAt,generationId:id,minutesVersion:`${id}:${index.generatedAt}`,totalShards:list.length,declaredCount:index.count??null};
 if(generation&&generation!==id)throw Error('DASHBOARD_GENERATION_CHANGED');
 if(index.hamburgerSummaryVersion===1&&Array.isArray(index.hamburgerSummary)){
  const records:ScreenMetric[]=index.hamburgerSummary.flatMap((row:any)=>{
   const symbol=String(row.symbol||''),market=row.market,f=row['15m'],h=row['60m'];if(!/^[1-9]\d{3,5}$/.test(symbol)||!['TWSE','TPEx'].includes(market))return [];
   const current=row.tradeDate===index.targetTradeDate;
   const complete=current&&row.complete===true&&typeof row.hamburgerMatched==='boolean'&&typeof row.close==='number'&&Number.isFinite(row.close)&&row.close>0&&[f,h].every(v=>v&&['close','ma5','ma10','slope5','slope10'].every(k=>typeof v[k]==='number'&&Number.isFinite(v[k])))&&/^\d{4}-\d{2}-\d{2}$/.test(String(row.tradeDate));
   const describe=(v:any)=>`MA5 ${v.ma5.toFixed(2)} (${v.slope5.toFixed(2)}%) / MA10 ${v.ma10.toFixed(2)} (${v.slope10.toFixed(2)}%)`;
   return [{symbol,market,burgerName:String(row.name||symbol),burger:complete?row.hamburgerMatched:undefined,burgerDate:row.tradeDate,burgerVersion:meta.minutesVersion,burgerState:complete?(row.hamburgerMatched?'match':'no-match'):'unavailable',burgerReason:complete?undefined:!current?'MINUTE_PUBLISHED_DATE_STALE':'MINUTE_HISTORY_INCOMPLETE',burgerValues:complete?`最新收盤 ${row.close.toFixed(2)} · 15分 ${describe(f)}；60分 ${describe(h)}`:undefined}];
  });
  return {...meta,embeddedSummary:true,records,errors:[],loadedStocks:records.length,loadedShards:0,nextCursor:null};
 }
 if(cursor===undefined)return {...meta,pageSize:1,embeddedSummary:false,records:[],errors:[],loadedStocks:0,nextCursor:list.length?0:null};
 const offset=Number(cursor),batch=list.slice(offset,offset+1),records:ScreenMetric[]=[],errors:any[]=[];let loadedStocks=0;
 const results=await Promise.allSettled(batch.map(async e=>{const {shard,path}=await shardDocument(e,index,fresh);if(!Array.isArray(shard.stocks))throw Error('R2_MINUTES_SHARD_SCHEMA_INVALID');return {path,rows:shard.stocks.map((stock:any)=>{const symbol=String(stock.symbol);if(!/^[1-9]\d{3,5}$/.test(symbol)||!symbol.startsWith(e.prefix)||stock.market&&stock.market!==e.market)return null;
 let value:ReturnType<typeof doubleBurger>|null=null;try{if(stock.indicators?.complete===true)value=doubleBurgerFrames({...stock.indicators['15'],date:stock.dataDate},{...stock.indicators['60'],date:stock.dataDate});else if(stock.indicators?.complete!==false){const fine=normalize(stock,e.market,symbol);if(fine)value=doubleBurger(fine);}}catch{}
 const current=(value?.date||stock.dataDate)===index.targetTradeDate,complete=current&&value?.complete===true,state=complete?(value!.match?'match':'no-match'):'unavailable',describe=(n:any)=>`MA5 ${n.ma5.toFixed(2)} (${n.slope5.toFixed(2)}%) / MA10 ${n.ma10.toFixed(2)} (${n.slope10.toFixed(2)}%)`;
 return {symbol,market:e.market,burger:complete?value!.match:undefined,burgerDate:value?.date||stock.dataDate,burgerState:state,burgerReason:state==='unavailable'?(!current?'MINUTE_PUBLISHED_DATE_STALE':'MINUTE_HISTORY_INCOMPLETE'):undefined,burgerVersion:meta.minutesVersion,burgerValues:complete?`最新收盤 ${value!.fifteen!.close.toFixed(2)} · 15分 ${describe(value!.fifteen)}；60分 ${describe(value!.sixty)}`:undefined};}).filter(Boolean)};}));
 for(let i=0;i<results.length;i++){const item=results[i];if(item.status==='fulfilled'){records.push(...item.value.rows);loadedStocks+=item.value.rows.length;}else errors.push({path:batch[i].path,errorCode:(item.reason as Error)?.message||'R2_MINUTE_SHARD_UNAVAILABLE'});}
 return {...meta,records,errors,loadedStocks,loadedShards:results.filter(r=>r.status==='fulfilled').length,cursor:offset,nextCursor:offset+batch.length<list.length?offset+batch.length:null};
}
