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
 let raw=data.raw;
 if(data.adjustmentCompleteness==='partial'){
  const last=data.adjusted.at(-1).date;if(last!==data.adjustedLatestDataDate||last>=data.latestDataDate)throw Error('MARKET_READER_ADJUSTED_DATE_INVALID');
  const dates=new Set(data.adjusted.map((b:any)=>b.date));raw=data.raw.filter((b:any)=>dates.has(b.date));
  if(raw.length!==data.adjusted.length)throw Error('MARKET_READER_ADJUSTED_SUBSET_INVALID');
 }
 assertDataset('adjustedPrice',data,{symbol,raw});
}
