import {canonicalMarketRecord,type CanonicalMarketRecord} from './canonical-market';
import type {ParsedDailyMarket} from './market-daily';
export const LATEST_MARKET_KEY='market:latest-canonical:v2';
export const stageKey=(date:string)=>`market:staging:v2:${date}`;
export type SourceStage={source:'TWSE'|'TPEx';requestedDate:string;responseDate:string|null;fetchedAt:string;rowCount:number;uniqueSymbols:number;normalizedRows:ParsedDailyMarket[];status:'FETCHED'|'INVALID'|'COMPLETE'|'PROMOTED';errors:string[];attempts:string[]};
export type MarketStage={requestedDate:string;status:SourceStage['status'];sources:SourceStage[];checkedAt:string;retryAfter?:number;error?:string};
type Entry={key:string;data:any;dataDate:string|null};
export type IngestionDeps={
 read:(key:string)=>Promise<any>;write:(key:string,data:any,date:string)=>Promise<any>;
 acquire:(source:'TWSE'|'TPEx',date:string,attempts:string[])=>Promise<ParsedDailyMarket[]>;
 lock:(owner:string)=>Promise<boolean>;unlock:(owner:string)=>Promise<void>;
 project:(date:string,sources:SourceStage[],canonical:CanonicalMarketRecord[])=>Promise<Entry[]>;
 promote:(entries:Entry[],owner:string,date:string)=>Promise<any>;
 afterPromotion?:(entries:Entry[])=>Promise<void>;
 now?:()=>number;
};
export function validateMarketSource(source:SourceStage,date:string){
 const rows=source.normalizedRows,errors:string[]=[];
 if(rows.length<=100)errors.push('INSUFFICIENT_ROWS');
 if(new Set(rows.map(r=>r.symbol)).size!==rows.length)errors.push('DUPLICATE_SYMBOL');
 if(rows.some(r=>r.tradeDate!==date)||!rows.length)errors.push('RESPONSE_DATE_MISMATCH');
 for(const r of rows){
  const c=canonicalMarketRecord({...r,market:source.source},{symbol:r.symbol,tradeDate:date});
  if(c.status!=='valid'||[c.open,c.high,c.low,c.close,c.volume].some(v=>v===null||!Number.isFinite(v)||v<0)||
   c.open!<=0||c.low!<=0||c.high!<Math.max(c.open!,c.close!)||c.low!>Math.min(c.open!,c.close!)){
   errors.push(`INVALID_OHLCV:${r.symbol}`);break;
  }
 }
 return errors;
}
/** Single engine for button/background/scheduler triggers. No UI or upstream calls elsewhere. */
export function createMarketIngestion(deps:IngestionDeps){
 const flights=new Map<string,Promise<any>>();const now=deps.now||Date.now;
 async function promoteDailyMarketDate(date:string,stage:MarketStage,owner:string){
  if(stage.status!=='COMPLETE'||stage.sources.length!==2||new Set(stage.sources.map(s=>s.source)).size!==2||
   stage.sources.some(s=>s.status!=='COMPLETE'||validateMarketSource(s,date).length))throw Error('INCOMPLETE_MARKET_PROMOTION');
  const records=stage.sources.flatMap(s=>s.normalizedRows.map(r=>canonicalMarketRecord({...r,market:s.source==='TWSE'?'上市':'上櫃'},{symbol:r.symbol,tradeDate:date})));
  if(new Set(records.map(r=>r.symbol)).size!==records.length)throw Error('DUPLICATE_CROSS_MARKET_SYMBOL');
  const entries=await deps.project(date,stage.sources,records);
  if(!entries.length||entries.some(e=>e.dataDate!==date))throw Error('DERIVED_DATE_MISMATCH');
  const promoted={...stage,status:'PROMOTED',sources:stage.sources.map(s=>({...s,status:'PROMOTED'}))};
  entries.push({key:`market:canonical-daily:v2:${date}`,data:{dataDate:date,records},dataDate:date},
   {key:LATEST_MARKET_KEY,data:{dataDate:date,canonicalKey:`market:canonical-daily:v2:${date}`},dataDate:date},
   {key:stageKey(date),data:promoted,dataDate:date});
  await deps.promote(entries,owner,date);
  try{await deps.afterPromotion?.(entries)}catch(error){console.error('Post-promotion outcomes pending',String(error))}
  return {status:'PROMOTED',dataDate:date,sources:summary(stage.sources)};
 }
 async function execute(date:string){
  const today=new Date(now()+8*3600000).toISOString().slice(0,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>today||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date)throw Error('INVALID_TARGET_DATE');
  const owner=crypto.randomUUID();
  if(!await deps.lock(owner))return {status:'IN_PROGRESS',requestedDate:date};
  try{
   const active=await deps.read(LATEST_MARKET_KEY);
   if(active?.dataDate>=date){
    if(active.dataDate===date)try{await deps.afterPromotion?.([])}catch(error){console.error('Post-promotion retry pending',String(error))}
    return {status:'UNCHANGED',dataDate:active.dataDate};
   }
   const previous=await deps.read(stageKey(date));
   if(previous?.data?.retryAfter>now())return {...previous.data, sources:summary(previous.data.sources),status:'RETRY_WAIT'};
   const sources=await Promise.all((['TWSE','TPEx'] as const).map(async source=>{
    const attempts:string[]=[];let rows:ParsedDailyMarket[]=[],failure:string|undefined;
    try{rows=await deps.acquire(source,date,attempts)}catch(error){failure=String(error)}
    const dates=[...new Set(rows.map(r=>r.tradeDate))];
    return {source,requestedDate:date,responseDate:dates.length===1?dates[0]:null,fetchedAt:new Date(now()).toISOString(),rowCount:rows.length,uniqueSymbols:new Set(rows.map(r=>r.symbol)).size,normalizedRows:rows,status:'FETCHED',errors:failure?[failure]:[],attempts} as SourceStage;
   }));
   const stage:MarketStage={requestedDate:date,status:'FETCHED',sources,checkedAt:new Date(now()).toISOString()};
   await deps.write(stageKey(date),stage,date);
   for(const source of sources){source.errors.push(...validateMarketSource(source,date));source.status=source.errors.length?'INVALID':'COMPLETE'}
   stage.status=sources.every(s=>s.status==='COMPLETE')?'COMPLETE':'INVALID';
   if(stage.status==='INVALID')stage.retryAfter=now()+60_000;
   await deps.write(stageKey(date),stage,date);
   if(stage.status!=='COMPLETE')return {status:'WAITING_UPSTREAM',requestedDate:date,sources:summary(sources)};
   try{return await promoteDailyMarketDate(date,stage,owner)}catch(error){
    // COMPLETE inputs stay staged; a failed projection/commit never publishes partial outputs.
    await deps.write(stageKey(date),{...stage,error:String(error),retryAfter:now()+60_000},date);
    return {status:'PROMOTION_FAILED',requestedDate:date,error:String(error),sources:summary(sources)};
   }
  }finally{await deps.unlock(owner)}
 }
 function runDailyMarketIngestion(date:string){
  const existing=flights.get(date);if(existing)return existing;
  const flight=execute(date).finally(()=>flights.delete(date));flights.set(date,flight);return flight;
 }
 return {runDailyMarketIngestion,promoteDailyMarketDate};
}
export function summary(sources:SourceStage[]){return sources.map(({normalizedRows,...source})=>source)}
