import {readSnapshot,readSnapshotDate,writeSnapshot,acquireMarketLease,releaseMarketLease,writeMarketSnapshotBatch} from './server-snapshot';
import {createMarketIngestion,stageKey,summary,LATEST_MARKET_KEY} from './market-ingestion-v2';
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
 project:async(date,sources)=>{
  const [oldStar,oldHistory]=await Promise.all([readSnapshot<any>(STAR_KEY),readSnapshot<any>(HISTORY_KEY)]);
  const flow=await buildMarketFlowFromDaily({date,twse:{rows:sources[0].normalizedRows,payload:{date:date.replaceAll('-','')}},tpex:sources[1].normalizedRows});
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
export const runDailyMarketIngestion=engine.runDailyMarketIngestion;
export const promoteDailyMarketDate=engine.promoteDailyMarketDate;
export async function marketIngestionStatus(date:string){
 const [staged,active,flow,heatmap,star]=await Promise.all([readSnapshot<any>(stageKey(date)),readSnapshot<any>(LATEST_MARKET_KEY),readSnapshot<any>(FLOW_KEY),readSnapshot<any>(HEATMAP_KEY),readSnapshot<any>(STAR_KEY)]);
 return {requestedDate:date,staging:staged?{...staged.data,sources:summary(staged.data.sources)}:null,
  canonicalDate:active?.dataDate||heatmap?.dataDate||null,flowDate:flow?.dataDate||null,heatmapDate:heatmap?.dataDate||null,starMapDate:star?.dataDate||null};
}
