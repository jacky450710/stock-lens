import {createNasObjectReader,nasR2Configured,nasHash} from './nas-institutional-reader';
import {marketReaderEnvironment} from './site-mode';
import {assertIntradayPublication,aggregatePublished15To60,publishedMinuteRows,doubleBurger} from './intraday-candles';
import type {ScreenMetric} from './smart-stock-screen';
const cache=new Map<string,{at:number;value:any}>(),pending=new Map<string,Promise<any>>();
function reader(){const e=marketReaderEnvironment();if(!nasR2Configured(e))return null;return createNasObjectReader({account:'f3daff96c8ef17ca3dc70c3ef051546e',bucket:'stock-lens-private',accessKey:String(e.R2_ACCESS_KEY_ID||''),secretKey:String(e.R2_SECRET_ACCESS_KEY||'')});}
async function document(path:string,fresh=false,proof?:any){const hit=cache.get(path);if(!fresh&&hit&&Date.now()-hit.at<60000&&(!proof?.generationId||hit.value.generationId===proof.generationId))return hit.value;if(pending.has(path))return pending.get(path);const read=reader();if(!read)return null;const task=(async()=>{let raw:Uint8Array;try{raw=await read(path);}catch(e){if((e as any)?.httpStatus===404){cache.set(path,{at:Date.now(),value:null});return null;}throw e;}if(proof?.sha256&&await nasHash(raw)!==proof.sha256||proof?.bytes&&raw.length!==proof.bytes)throw Error('R2_MINUTES_HASH_MISMATCH');const value=JSON.parse(new TextDecoder().decode(raw));cache.set(path,{at:Date.now(),value});while(cache.size>190)cache.delete(cache.keys().next().value!);return value;})().finally(()=>pending.delete(path));pending.set(path,task);return task;}
function normalize(stock:any,market:string,symbol:string){
 const label=market==='TPEx'||market==='上櫃'?'上櫃':'上市';
 const saved=[stock.fifteen,stock.minutes15,stock.intervals?.['15'],stock.snapshots?.['15'],stock.intervalMinutes===15?stock:null].find(s=>s?.bars?.length);
 if(saved){assertIntradayPublication(saved);if(saved.symbol!==symbol||saved.market!==label)throw Error('R2_MINUTES_IDENTITY_MISMATCH');return {...saved,sourceLabel:'NAS R2 · '+(saved.sourceLabel||'15分K')};}
 const rows=stock.bars15||stock.minutes?.['15']||stock.intervals?.['15']||stock.bars||stock.rows;
 if(!Array.isArray(rows)||stock.intervalMinutes&&stock.intervalMinutes!==15||stock.unit&&stock.unit!=='shares')return null;
 const now=Date.now(),fine=rows.filter((b:any)=>['open','high','low','close','volume'].every(k=>b[k]!==null&&b[k]!==undefined&&String(b[k]).trim()!=='')&&!b.provisional&&b.completeness!=='partial').map((b:any)=>({symbol,source:'nas-r2',startTime:b.startTime||b.time||(typeof b.timestamp==='number'?new Date(b.timestamp*1000).toISOString():b.date),open:Number(b.open),high:Number(b.high),low:Number(b.low),close:Number(b.close),volume:Number(b.volume)})).filter((b:any)=>['open','high','low','close','volume'].every(k=>Number.isFinite(b[k]))&&Date.parse(b.startTime)+15*60000<=now);
 if(!fine.length)return null;return publishedMinuteRows(fine,symbol,label);
}
async function minuteIndex(fresh=false){
 try{const root=await document('minutes_latest.json',fresh);if(root)return root;}catch{}
 try{const catalog=await document('nas-v036/latest.json',fresh);for(const ref of (catalog?.releases||[]).slice(0,3)){try{const manifest=await document(ref.path,fresh,{sha256:ref.sha256});if(manifest.generationId!==ref.generationId||manifest.quality?.dailyMarketPublishable!==true)continue;const file=manifest.files?.['minutes_latest.json'];if(!file)continue;const path=file.path.startsWith('nas-v036/')?file.path:'nas-v036/'+file.path,index=await document(path,fresh,file);return {...index,shards:(index.shards||[]).map((s:any)=>({...s,path:s.path.startsWith('nas-v036/')?s.path:'nas-v036/'+s.path}))};}catch{}}}catch{}return null;
}
export async function r2PublishedIntraday(symbol:string,market:string,interval:15|60,fresh=false){
 const m=market==='上櫃'||market==='TPEx'?'TPEx':'TWSE',prefix=symbol.slice(0,2);let index:any=null;try{index=await minuteIndex(fresh);}catch{}
 const entry=index?.shards?.find((s:any)=>s.market===m&&String(s.prefix)===prefix),path=entry?.path||`minutes/${m}/${prefix}.json`;
 try{const shard=await document(path,fresh,entry),stock=shard?.stocks?.find((s:any)=>String(s.symbol)===symbol&&(s.market===m||s.market===market||!s.market))||shard?.symbol===symbol&&shard;
 if(!stock)return null;if(interval===60){const hour=stock.sixty||stock.minutes60||stock.intervals?.['60']||(stock.intervalMinutes===60?stock:null);if(hour?.bars?.length){assertIntradayPublication(hour);if(hour.symbol===symbol&&hour.market===(m==='TPEx'?'上櫃':'上市'))return {...hour,sourceStatus:'nas-r2',r2Path:path};}}const value=normalize(stock,m,symbol);return value?{...(interval===60?aggregatePublished15To60(value):value),sourceStatus:'nas-r2',generationId:shard.generationId||index?.generationId,r2Path:path}:null;}catch{return null;}
}
/** One index and bounded prefix reads; never fan out Yahoo per-stock from a whole-market request. */
export async function r2MinuteScreen(fresh=false){
 let index:any;try{index=await minuteIndex(fresh);}catch{return {kind:'minutes',asOf:null,records:[],errors:[{errorCode:'R2_MINUTES_NOT_PUBLISHED'}]};}
 const entries=Array.isArray(index?.shards)?index.shards:[],records:ScreenMetric[]=[],errors:any[]=[];
 for(let i=0;i<entries.length;i+=6){const results=await Promise.allSettled(entries.slice(i,i+6).map(async(e:any)=>{const shard=await document(e.path,fresh,{...e,generationId:index.generationId});return (shard?.stocks||[]).flatMap((stock:any)=>{try{const fine=normalize(stock,e.market,String(stock.symbol));if(!fine)return [];const v=doubleBurger(fine);if(!v.complete)return [];const describe=(n:any)=>`MA5 ${n.ma5.toFixed(2)} (${n.slope5.toFixed(2)}%) / MA10 ${n.ma10.toFixed(2)} (${n.slope10.toFixed(2)}%)`;return [{symbol:String(stock.symbol),market:e.market,burger:v.match,burgerDate:v.date,burgerValues:`15分 ${describe(v.fifteen)}；60分 ${describe(v.sixty)}`}];}catch{return [];}});}));for(const item of results)if(item.status==='fulfilled')records.push(...item.value);else errors.push({errorCode:'R2_MINUTE_SHARD_UNAVAILABLE'});}
 return {kind:'minutes',asOf:index?.targetTradeDate||null,generationId:index?.generationId,records,errors};
}
