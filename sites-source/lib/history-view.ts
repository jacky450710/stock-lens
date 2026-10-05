import {readSnapshot,writeSnapshot,snapshotKeys} from './server-snapshot';
import {acquireMarketRefreshLock} from './market-refresh-lock';
import {validDailyBar,type DailyRecord} from './canonical-daily';
import {ACTION_VERSION,actionKey,contentRevision,covers,normalizeActions,safeFailure,updateActionLedger,validatedLedger,type ActionLedger,type EventFetcher} from './corporate-action-ledger';

export const HISTORY_VERSION='history-v6-local';
export const historyKey=(id:string)=>`${HISTORY_VERSION}:${id}`;
export const historyJobKey=(id:string)=>`${HISTORY_VERSION}:job:${id}`;
const inFlight=new Map<string,Promise<any>>();
const rawRevision=(bars:any[])=>contentRevision(bars.map(b=>[b.date,b.open,b.high,b.low,b.close,b.volume,b.turnoverValue??null]));
function nativeStock(base:any){return base?.rawPriceBasis==='native'||base?.bars?.every((b:any)=>/FinMind TaiwanStockPrice|TWSE STOCK_DAY|TWSE.*指定交易日|unadjusted daily OHLC/.test(b.source||''));}
function mergedRaw(base:any,previous?:any){
 if(!base?.bars?.length)throw Error('EMPTY_RAW_OHLC');
 if(!nativeStock(base))throw Error('NATIVE_PRICE_BASIS_UNVERIFIED');
 const latest=base.bars.at(-1).date,map=new Map<string,DailyRecord>();
 if(previous?.symbol===base.id&&Array.isArray(previous.raw))for(const b of previous.raw)if(b.date<=latest)map.set(b.date,b);
 for(const b of base.bars){if(b.symbol&&b.symbol!==base.id)throw Error('RAW_SYMBOL_MISMATCH');map.set(b.date,b);}
 const rows=[...map.values()].sort((a,b)=>a.date.localeCompare(b.date));if(!rows.length||!rows.every(b=>validDailyBar(b)&&(!b.symbol||b.symbol===base.id)))throw Error('INVALID_RAW_OHLC');return rows;
}
// Reuse only identical native bars with the same factor. A new event changes
// its historical prefix; a new no-action day only appends/updates that day.
export function locallyAdjusted(raw:DailyRecord[],actions:ActionLedger['actions'],previous?:any){
 const events=actions.filter(a=>a.date<=raw.at(-1)!.date).sort((a,b)=>b.date.localeCompare(a.date));
 const old=new Map<string,any>((previous?.raw||[]).map((b:any,i:number)=>[b.date,{raw:b,adjusted:previous.adjusted?.[i]}]));
 const adjusted:any[]=new Array(raw.length);let reused=0,cursor=0,factor=1;
 for(let i=raw.length-1;i>=0;i--){
  const bar=raw[i];while(cursor<events.length&&events[cursor].date>bar.date)factor*=events[cursor++].factor;
  if(!Number.isFinite(factor)||factor<=0)throw Error('INVALID_ACTION_FACTOR');
  const prior=old.get(bar.date),same=prior?.adjusted?.adjustmentFactor===factor&&['open','high','low','close','volume','turnoverValue'].every(k=>(prior.raw[k]??null)===((bar as any)[k]??null));
  if(same&&validDailyBar(prior.adjusted)&&prior.adjusted.volume===bar.volume&&['open','high','low','close'].every(k=>prior.adjusted[k]===(bar as any)[k]*factor)){reused++;adjusted[i]=prior.adjusted;continue;}
  const b={...bar,open:bar.open*factor,high:bar.high*factor,low:bar.low*factor,close:bar.close*factor,adjustmentFactor:factor,rawOHLC:{open:bar.open,high:bar.high,low:bar.low,close:bar.close},source:'Local corporate-action calculation',previousClose:null,change:null,changePercent:null};
  if(!validDailyBar(b))throw Error('INVALID_ADJUSTED_OHLC');adjusted[i]={...b,adjustedOHLC:{open:b.open,high:b.high,low:b.low,close:b.close}};
 }
 return {adjusted,recomputedBars:raw.length-reused,reusedBars:reused};
}
function validPrepared(data:any,raw:DailyRecord[],revision:string,ledger:ActionLedger|null){
 if(!data||data.version!==HISTORY_VERSION||data.adjustmentStatus!=='VALIDATED'||data.rawRevision!==revision||data.corporateActionRevision!==ledger?.revision||!covers(ledger,raw[0].date,raw.at(-1)!.date)||data.latestDataDate!==raw.at(-1)!.date||data.adjusted?.length!==raw.length||data.raw?.length!==raw.length)return false;
 const events=ledger!.actions.filter(a=>a.date<=raw.at(-1)!.date).sort((a,b)=>b.date.localeCompare(a.date));let factor=1,cursor=0;
 for(let i=raw.length-1;i>=0;i--){
  const r=raw[i],b=data.adjusted[i];while(cursor<events.length&&events[cursor].date>r.date)factor*=events[cursor++].factor;
  if(!validDailyBar(b)||b.date!==r.date||b.volume!==r.volume||b.adjustmentFactor!==factor||!['date','open','high','low','close','volume','turnoverValue'].every(k=>(data.raw[i][k]??null)===((r as any)[k]??null))||!['open','high','low','close'].every(k=>b[k]===(r as any)[k]*factor))return false;
 }
 return true;
}
function diagnostics(raw:any[],ledger:ActionLedger|null,cache:'HIT'|'MISS',status:string,stage:string|null,extra:any={}){return {rawSource:[...new Set(raw.map(b=>b.source).filter(Boolean))],rawDataCount:raw.length,corporateActionSource:ledger?.source||null,corporateActionCount:ledger?ledger.actions.length:null,corporateActionRevision:ledger?.revision||null,coverageFrom:ledger?.coverageFrom||null,coverageThrough:ledger?.coverageThrough||null,adjustedCalculationStatus:status,cacheStatus:cache,fallbackUsed:ledger?.fallbackUsed||false,failureStage:stage,...extra};}
export async function readPreparedHistory(id:string){
 const [stock,saved,events,job]=await Promise.all([readSnapshot<any>('stock:'+id),readSnapshot<any>(historyKey(id)),readSnapshot<ActionLedger>(actionKey(id)),readSnapshot<any>(historyJobKey(id))]);
 const base=stock?.data;let raw:DailyRecord[]=[];
 try{raw=mergedRaw(base,saved?.data);}catch(error){const pending=!base?.bars?.length&&job?.data?.status!=='FAILED';return {version:HISTORY_VERSION,symbol:id,latestDataDate:base?.bars?.at(-1)?.date||null,raw:base?.bars||[],adjusted:null,adjustmentStatus:pending?'INITIALIZING':'REQUEST_FAILED',errorReason:pending?null:safeFailure(error),cacheStatus:'MISS',checkedAt:new Date().toISOString(),diagnostics:diagnostics(base?.bars||[],null,'MISS',pending?'INITIALIZING':'UNAVAILABLE',pending?null:'RAW_OHLC'),refreshPending:true};}
 const ledger=await validatedLedger(events?.data,id,base.market),revision=await rawRevision(raw),ready=saved?.data?.symbol===id&&validPrepared(saved?.data,raw,revision,ledger);
 const refreshPending=!ready||!!ledger&&Date.now()>=ledger.nextCheckAt&&Date.now()>=(job?.data?.nextRetryAt||0);
 if(ready)return {...saved!.data,raw,cacheStatus:'snapshot',refreshPending,diagnostics:diagnostics(raw,ledger,'HIT','READY',null,{refreshFailureStage:job?.data?.failureStage||null,attempts:job?.data?.attempts||[],recomputedBars:0})};
 const failed=job?.data?.status==='FAILED',stage=failed?job!.data.failureStage:saved?.data?'CACHE_VALIDATION':null;
 return {version:HISTORY_VERSION,symbol:id,latestDataDate:raw.at(-1)!.date,raw,adjusted:null,rawPriceBasis:'native',rawRevision:revision,sourceRevision:HISTORY_VERSION+':raw:'+revision,adjustmentStatus:failed?'REQUEST_FAILED':'INITIALIZING',adjustmentSource:'Local corporate-action calculation',adjustmentBasis:'latest-trading-day',adjustmentActions:ledger?.actions||[],errorReason:failed?job!.data.code:null,checkedAt:new Date().toISOString(),cacheStatus:'MISS',refreshPending:true,retryAfterSeconds:Math.max(2,Math.ceil(((job?.data?.nextRetryAt||0)-Date.now())/1000)),warnings:[],diagnostics:diagnostics(raw,ledger,'MISS',failed?'RETRY_PENDING':'INITIALIZING',stage,{attempts:job?.data?.attempts||[]})};
}
async function legacyHistory(id:string,market:string){
 const keys=await snapshotKeys('history-v5-technical:'+id+':');
 for(const key of keys.sort().reverse()){
  const data=(await readSnapshot<any>(key))?.data;
  if(data?.symbol===id&&data.rawPriceBasis==='native'&&data.raw?.length&&data.raw.every(validDailyBar)){
   let ledger:ActionLedger|null=null;
   if(data.adjustmentStatus==='VALIDATED'&&/^(TWSE official|FinMind corporate action)/.test(data.adjustmentSource||'')&&Array.isArray(data.adjustmentActions)){
    const start=data.raw[0].date,end=data.raw.at(-1).date,actions=normalizeActions(data.adjustmentActions,start,end);
    ledger={version:ACTION_VERSION,symbol:id,market,coverageFrom:start,coverageThrough:end,complete:true,actions,revision:await contentRevision(actions.map(a=>[a.date,a.factor])),source:data.adjustmentSource,checkedAt:data.checkedAt,nextCheckAt:Date.now()+6*3600000,families:['dividend-rights','capital-reduction','split-consolidation','par-value'].map(name=>({name,source:data.adjustmentSource,status:'COMPLETE'})),fallbackUsed:true};
   }
   return {data,ledger};
  }
 }
 return null;
}
export async function historyView(id:string,force:boolean,fm:EventFetcher){
 if(inFlight.has(id))return inFlight.get(id);
 const task=(async()=>{
  const job=(await readSnapshot<any>(historyJobKey(id)))?.data;if(!force&&job?.nextRetryAt>Date.now())return readPreparedHistory(id);
  const lock=await acquireMarketRefreshLock(Date.now(),'technical-history:lease:'+id);if(!lock)return readPreparedHistory(id);
  const heartbeat=setInterval(()=>{void lock.renew().catch(()=>{})},15000);let stage='RAW_OHLC',attempts:any[]=[],raw:DailyRecord[]=[],ledger:ActionLedger|null=null;
  try{
   const base=(await readSnapshot<any>('stock:'+id))?.data,saved=(await readSnapshot<any>(historyKey(id)))?.data;
   let previous=saved;
   if(!previous){const legacy=await legacyHistory(id,base?.market);previous=legacy?.data;if(legacy?.ledger&&!((await readSnapshot<any>(actionKey(id)))?.data))await writeSnapshot(actionKey(id),legacy.ledger,legacy.ledger.coverageThrough);}
   raw=mergedRaw(base,previous);const revision=await rawRevision(raw);
   ledger=await validatedLedger((await readSnapshot<ActionLedger>(actionKey(id)))?.data,id,base.market);
   if(!force&&validPrepared(saved,raw,revision,ledger)&&Date.now()<ledger!.nextCheckAt)return readPreparedHistory(id);
   await writeSnapshot(historyJobKey(id),{status:'RUNNING',startedAt:new Date().toISOString()},raw.at(-1)!.date);
   stage='CORPORATE_ACTIONS';
   try{const result=await updateActionLedger(id,base.market,raw[0].date,raw.at(-1)!.date,fm,force);ledger=result.ledger;attempts=result.attempts;}
   catch(error){attempts=(error as any)?.attempts||[];if(!covers(ledger,raw[0].date,raw.at(-1)!.date))throw error;ledger={...ledger!,fallbackUsed:true};}
   stage='CALCULATION';const result=locallyAdjusted(raw,ledger!.actions,saved),sourceRevision=HISTORY_VERSION+':'+await contentRevision([revision,ledger!.revision]);
   const data={version:HISTORY_VERSION,symbol:id,raw,adjusted:result.adjusted,rawPriceBasis:'native',rawRevision:revision,corporateActionRevision:ledger!.revision,sourceRevision,adjustmentVersion:sourceRevision,latestDataDate:raw.at(-1)!.date,adjustmentStatus:'VALIDATED',adjustmentSource:'Local corporate-action calculation',adjustmentBasis:'latest-trading-day',adjustmentActions:ledger!.actions,errorReason:null,sourceDiagnostics:attempts,checkedAt:new Date().toISOString(),warnings:[],diagnostics:diagnostics(raw,ledger,'MISS','READY',null,{...result,adjusted:undefined,attempts})};
   // A concurrent stock refresh cannot publish a series for an obsolete native generation.
   const current=(await readSnapshot<any>('stock:'+id))?.data;if(await rawRevision(mergedRaw(current,previous))!==revision)throw Error('RAW_CHANGED_DURING_PREPARATION');
   stage='PERSISTENCE';if(!validPrepared(saved,raw,revision,ledger))await writeSnapshot(historyKey(id),data,data.latestDataDate);
   const refreshFailed=attempts.some(a=>a.status==='FAILED')&&Date.now()>=ledger!.nextCheckAt;
   await writeSnapshot(historyJobKey(id),{status:'READY',completedAt:new Date().toISOString(),failureStage:refreshFailed?'CORPORATE_ACTIONS':null,attempts,nextRetryAt:refreshFailed?Date.now()+30000:0},data.latestDataDate);
   return readPreparedHistory(id);
  }catch(error){
   const failure={status:'FAILED',failureStage:stage,code:safeFailure(error),attempts:(error as any)?.attempts||attempts,nextRetryAt:Date.now()+(safeFailure(error)==='RAW_CHANGED_DURING_PREPARATION'?2000:30000),checkedAt:new Date().toISOString()};
   try{await writeSnapshot(historyJobKey(id),failure,raw.at(-1)?.date||null);}catch{}
   const data=await readPreparedHistory(id);return {...data,diagnostics:{...data.diagnostics,failureStage:data.adjustmentStatus==='VALIDATED'?null:stage,refreshFailureStage:stage},errorReason:data.adjustmentStatus==='VALIDATED'?null:failure.code};
  }finally{clearInterval(heartbeat);await lock.release();}
 })().finally(()=>inFlight.delete(id));inFlight.set(id,task);return task;
}
