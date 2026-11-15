import {officialLatest,refreshAnomalyUniverse} from './institutional-history-sync';
import {backfillTwseDay,finalizeInstitutionalHistory} from './institutional-market-history';
import {backfillTpexDay} from './institutional-tpex-history';
import {readSnapshot,writeSnapshot} from './server-snapshot';
import {refreshEtf} from './etf-holdings';

let pending:Promise<unknown>|null=null;
/** Persist bounded batches outside the response. A failed market cannot block its peer. */
export function initializeRankings(){
 if(pending)return pending;
 pending=(async()=>{
  const official=await officialLatest(false);
  const markets=await Promise.allSettled((['TWSE','TPEx'] as const).map(async market=>{
   const latest=official.dates[market==='TWSE'?'twse':'tpex'];if(!latest)return;
   const key=`ranking-initialization:${market}`,saved=(await readSnapshot<any>(key))?.data;
   if(saved?.latestDate===latest&&saved.status==='ready'&&saved.readyDays>=40)return;
   if(saved?.lastError&&Date.now()-saved.updatedAt<60_000)return;
   let cursor=saved?.latestDate===latest?saved.cursor:latest;
   let readyDays=saved?.latestDate===latest?saved.readyDays||0:0;
   try{
    for(let i=0;i<4&&readyDays<40;i++){
     const day=await (market==='TWSE'?backfillTwseDay:backfillTpexDay)(cursor);
     if(day.status!=='NO_DATA')readyDays++;
     cursor=new Date(Date.parse(cursor+'T00:00:00Z')-86400000).toISOString().slice(0,10);
    }
    if(readyDays>=40)await finalizeInstitutionalHistory(market);
    await writeSnapshot(key,{status:readyDays>=40?'ready':'building',latestDate:latest,cursor,readyDays,updatedAt:Date.now(),lastError:null},latest);
   }catch(e){await writeSnapshot(key,{status:'building',latestDate:latest,cursor,readyDays,updatedAt:Date.now(),lastError:e instanceof Error?e.message:'SOURCE_UNAVAILABLE'},latest)}
  }));
  return markets.map(r=>r.status);
 })().finally(()=>{pending=null});return pending;
}
export async function refreshRankingSnapshots(){
 // Separate tasks start together, retaining their last successful D1 generations.
 return Promise.allSettled([initializeRankings(),refreshAnomalyUniverse(false,2),refreshEtf('active'),refreshEtf('passive')]);
}
