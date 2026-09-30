import {readSnapshot,readSnapshotDate,writeSnapshot,acquireMarketLease,releaseMarketLease,writeMarketSnapshotBatch} from './server-snapshot';
import {createMarketIngestion,stageKey,summary,LATEST_MARKET_KEY,stagingEligibility,validateTargetDate} from './market-ingestion-v2';
import {fetchTwseDailyClose,fetchTpexDailyClose} from './market-acquisition';
import {buildMarketFlowFromDaily} from './market-flow-builder';
import {buildDailyMarketProjections,FLOW_KEY,HISTORY_KEY,HEATMAP_KEY,STAR_KEY} from "./market-ingestion-projections";
import {captureOutcomePriceDay,matureSignalOutcomesV1B} from './signal-history-outcome-reader';
export {FLOW_KEY,HISTORY_KEY,HEATMAP_KEY,STAR_KEY} from "./market-ingestion-projections";
export const currentMarketTarget=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10);
const engine=createMarketIngestion({
 read:readSnapshot,write:writeSnapshot,lock:acquireMarketLease,unlock:releaseMarketLease,promote:writeMarketSnapshotBatch,
 acquire:async(source,date,attempts)=>{
  const rows=source==='TWSE'?(await fetchTwseDailyClose(date.replaceAll('-',''))).rows:await fetchTpexDailyClose(date,message=>attempts.push(message));
  // Same ordinary-stock universe already consumed by the existing heatmap.
  return rows.filter(row=>/^\d{4}$/.test(row.symbol)&&!row.symbol.startsWith('0'));
 },
 project:async(date,sources,_canonical,storedOnly)=>{
  const [oldStar,oldHistory]=await Promise.all([readSnapshot<any>(STAR_KEY),readSnapshot<any>(HISTORY_KEY)]);
  const flow=await buildMarketFlowFromDaily({date,storedOnly,twse:{rows:sources.find(s=>s.source==='TWSE')!.normalizedRows},tpex:sources.find(s=>s.source==='TPEx')!.normalizedRows});
  return buildDailyMarketProjections(date,flow,oldStar,oldHistory);
 },
 afterPromotion:async entries=>{
  let heatmap=entries.find(e=>e.key===HEATMAP_KEY)?.data;
  if(!heatmap){
   const active=await readSnapshotDate(HEATMAP_KEY);
   if(!active||await readSnapshotDate(`signal-history:canonical-price-day:v1b:${active}`)===active)return;
   heatmap=(await readSnapshot<any>(HEATMAP_KEY))?.data;
  }
  if(heatmap){await captureOutcomePriceDay(heatmap);await matureSignalOutcomesV1B()}
 },
});
export const resumeStagedMarketPromotion=engine.resumeStagedMarketPromotion;
export const runDailyMarketIngestion=engine.runDailyMarketIngestion;
export const promoteDailyMarketDate=engine.promoteDailyMarketDate;
export async function marketIngestionStatus(date:string){
 validateTargetDate(date);
 const [staged,active,flow,heatmap,star]=await Promise.all([readSnapshot<any>(stageKey(date)),readSnapshot<any>(LATEST_MARKET_KEY),readSnapshot<any>(FLOW_KEY),readSnapshot<any>(HEATMAP_KEY),readSnapshot<any>(STAR_KEY)]);
 const canonical=active?.data?.canonicalKey?await readSnapshot<any>(active.data.canonicalKey):null;
 const stamp=(s:any)=>s?{dataDate:s.dataDate,updatedAt:new Date(s.updatedAt).toISOString(),chunkCount:s.chunkCount}:null;
 return {requestedDate:date,staging:staged?{...staged.data,sources:summary(staged.data.sources),manifest:stamp(staged)}:null,
  guard:stagingEligibility(date,staged),pointer:active?{...active.data,...stamp(active)}:null,
  canonicalDate:canonical?.dataDate||null,flowDate:flow?.dataDate||null,heatmapDate:heatmap?.dataDate||null,starMapDate:star?.dataDate||null,
  snapshots:{canonical:stamp(canonical),flow:stamp(flow),heatmap:stamp(heatmap),starMap:stamp(star)}};
}
