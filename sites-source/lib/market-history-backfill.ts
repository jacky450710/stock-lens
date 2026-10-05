import {readSnapshot,writeSnapshot,snapshotKeys} from './server-snapshot';
import {readClassifiedFlow} from './classified-flow-cache';
import {refreshMarketSnapshot} from '@/app/api/market-flow/route';
import {acquireMarketRefreshLock} from './market-refresh-lock';
import {sameMarketGeneration} from './market-flow-view';
import {marketSourceConfiguration} from './market-source-proxy';
export const BACKFILL_KEY='market-history:backfill-status:v1';
export async function marketHistoryStatus(){
 const [state,tw,tp]=await Promise.all([readSnapshot<any>(BACKFILL_KEY),readSnapshot<any>('institutional-history:calendar:TWSE'),readSnapshot<any>('institutional-history:calendar:TPEx')]);
 const counts={twse:tw?.data?.readyDates||0,tpex:tp?.data?.readyDates||0};
 const sessions=await Promise.all((await snapshotKeys('market-session:official-v1:')).map(k=>readSnapshot<any>(k)));
 const storedValidDays={twse:sessions.filter(s=>s?.data?.coverage?.twse).length,tpex:sessions.filter(s=>s?.data?.coverage?.tpex).length};
 return {...state?.data,target:30,counts,storedValidDays,tradingDates:{twse:tw?.data?.dates||[],tpex:tp?.data?.dates||[]},sourceConfiguration:marketSourceConfiguration()};
}
// Runs in waitUntil/scheduled only. Persisted eligibility and a separate job lease
// deduplicate visitors; canonical refresh also holds the shared market-write lease.
export async function runHistoricalBackfill({budgetMs=15_000,maxBatches=2}={}){
 const previous=(await readSnapshot<any>(BACKFILL_KEY))?.data;
 if(previous?.nextRunAt>Date.now())return {skipped:true};
 const lease=await acquireMarketRefreshLock(Date.now(),'market-history:backfill-lease:v1');
 if(!lease)return {skipped:true,reason:'LOCKED'};
 const started=Date.now();
 try{
  let summary=(await readClassifiedFlow('summary'))?.data;
  const history=(await readClassifiedFlow('history'))?.data;
  const currentSchema=history?.sectorFrames?.length && history.sectorFrames.every((f:any)=>f.byMarket);
  if(summary?.rows?.length && currentSchema && sameMarketGeneration(summary,history) && history.historyTargetReached && (summary.marketCoverage?.tpex || previous?.nextSourceRetryAt>Date.now())){await writeSnapshot(BACKFILL_KEY,{...previous,status:summary.marketCoverage?.tpex?'COMPLETE':'PARTIAL',nextRunAt:Date.now()+30*60_000},summary.date);return {skipped:true,reason:'READY'};}
  await writeSnapshot(BACKFILL_KEY,{...previous,status:'RUNNING',startedAt:new Date().toISOString(),nextRunAt:Date.now()+60_000},null);
  if(!summary?.rows?.length){
   const r=await refreshMarketSnapshot(new Request('https://backfill.internal/api/market-flow'),{reuseComplete:true});
   const j=await r.json() as any;
   if(!r.ok||j.refreshInProgress||!j.rows?.length)throw Error(j.error||'等待首份官方市場快照');
   summary=j;
  }else if(!summary.marketCoverage?.tpex && !(previous?.nextSourceRetryAt>Date.now())){
   const r=await refreshMarketSnapshot(new Request('https://backfill.internal/api/market-flow?refresh=1'),{targetDate:summary.date,reuseComplete:true});
   if(r.ok){const j=await r.json() as any;if(j.rows?.length&&!j.refreshInProgress)summary=j;}
  }
  let result:any=history,batches=0;
  while(batches<maxBatches && Date.now()-started<budgetMs){
   const r=await refreshMarketSnapshot(new Request('https://backfill.internal/api/market-flow?mode=history'),{targetDate:summary.date,reuseComplete:true,historyBatchSize:2});
   const j=await r.json() as any;
   if(!r.ok||j.refreshInProgress)throw Error(j.error||'其他更新工作正在執行');
   const before=JSON.stringify(result?.historyAvailability||{});result=j;summary=j;batches++;
   if(j.historyTargetReached || before===JSON.stringify(j.historyAvailability||{}))break;
  }
  const state={status:result?.historyTargetReached?(summary.marketCoverage?.tpex?'COMPLETE':'PARTIAL'):'PENDING',date:summary.date,officialRevision:summary.officialRevision,counts:result?.historyAvailability||{},batches,checkedAt:new Date().toISOString(),
   nextRunAt:Date.now()+(result?.historyTargetReached?30*60_000:60_000),nextSourceRetryAt:summary.marketCoverage?.tpex?undefined:Date.now()+30*60_000,error:undefined};
  await writeSnapshot(BACKFILL_KEY,state,summary.date);return state;
 }catch(error){
  const state={...previous,status:'WAITING',error:error instanceof Error?error.message:String(error),checkedAt:new Date().toISOString(),nextRunAt:Date.now()+60_000};
  await writeSnapshot(BACKFILL_KEY,state,null);return state;
 }finally{await lease.release()}
}
