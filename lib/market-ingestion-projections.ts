import {buildMarketHeatmap} from "./market-heatmap-builder";
import {buildSectorSnapshots} from "./sector-snapshot";
import {CLASSIFICATION_VERSION} from "./market-themes";
import {MARKET_RECORD_VERSION} from "./canonical-market";
export const FLOW_KEY=`market-flow:summary:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2:anomaly-v1`;
export const HISTORY_KEY=`market-flow:history:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2:anomaly-v1`;
export const HEATMAP_KEY=`market-heatmap:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2`;
export const STAR_KEY='star-map:complete:v2';

export function buildDailyMarketProjections(date:string,flow:any,oldStar:any,oldHistory:any){
  if(flow.marketDate!==date||flow.rows.some((r:any)=>r.tradeDate!==date))throw Error("FLOW_PRICE_DATE_MISMATCH");
  const heatmap=buildMarketHeatmap(flow);
  if(heatmap.stocks.length<100)throw Error('INVALID_MARKET_DATA');
  const sameDay=flow.institutionalDate===date&&flow.tpexDate===date;
  const prior=oldStar?.data||oldHistory?.data;
  if(!prior?.sectorFrames?.length)throw Error('STAR_MAP_BASE_UNAVAILABLE');
  // Preserve observed historical frames. Never multiply an older institution day by a new price.
  const sectorFrames=sameDay?[...prior.sectorFrames.filter((frame:any)=>frame.date!==date),...buildSectorSnapshots([{date,rows:flow.rows.filter((r:any)=>r.institutionalDataDate===date)}])]:prior.sectorFrames;
  const star={...prior,date,marketDate:date,priceDataDate:date,institutionalDate:flow.institutionalDate,tpexDate:flow.tpexDate,
   rows:flow.rows,replay:sameDay?[{date,rows:flow.rows}]:prior.replay,sectorFrames,
   status:sameDay?'ready':'institutional_data_pending',fetchedAt:flow.fetchedAt};
  const history={...(oldHistory?.data||{}),...star,rows:flow.rows.slice(0,1),count:flow.count};
  return [{key:FLOW_KEY,data:flow,dataDate:date},{key:HEATMAP_KEY,data:heatmap,dataDate:date},
   {key:STAR_KEY,data:star,dataDate:date},{key:HISTORY_KEY,data:history,dataDate:date}];
}
