import {validDate,latestCompletedDate} from './data-integrity';
/** Read only already resolved price dates. A stale legacy alias must not pin a newer quote's request. */
export function institutionalHistoryAnchor(detail:{latestQuoteDate?:string;latestPriceDate?:string;latestOfficialQuote?:{tradeDate?:string};quote?:{tradeDate?:string};bars?:{date:string}[]},ceiling=latestCompletedDate()){
 return [detail.latestQuoteDate,detail.latestPriceDate,detail.latestOfficialQuote?.tradeDate,detail.quote?.tradeDate,detail.bars?.at(-1)?.date].filter((d):d is string=>typeof d==='string'&&validDate(d)&&d<=ceiling).sort().at(-1);
}
