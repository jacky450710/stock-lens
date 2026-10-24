import {adjustedWindow} from './adjusted-window';
import {assertDataset} from './dataset-validation';
import catalog from './data/stocks.json';
/** Validate retained adjusted history against exactly its raw-date subset.
 * The older adjusted series never pretends to include new unadjusted days. */
export function assertReaderHistory(data:any,symbol:string){
 if(data.symbol!==symbol||!data.raw?.length||data.raw.at(-1).date!==data.latestDataDate)throw Error('MARKET_READER_HISTORY_DATE_INVALID');
 const market=catalog.stocks.find(s=>s.id===symbol)?.market;
 if(!market||data.market&&data.market!==market||data.raw.some((r:any)=>r.market&&r.market!==market))throw Error('MARKET_READER_HISTORY_MARKET_INVALID');
 assertDataset('rawPrice',data.raw,{symbol,market});
 if(!data.adjusted?.length)return;
 const window=adjustedWindow(data.raw,{adjusted:data.adjusted,revision:data.adjustmentVersion},symbol,market);
 if(!window||window.through!==data.adjustedLatestDataDate||(!window.validation.complete&&data.adjustmentCompleteness!=='partial'))throw Error('MARKET_READER_ADJUSTED_SUBSET_INVALID');
}
