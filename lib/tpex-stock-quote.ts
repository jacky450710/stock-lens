import {validateLiveQuote} from './live-market';
import {MarketReaderError} from './market-reader-protocol';
export type TpexQuoteAttempt={dataset:string;errorCode:string;httpStatus:number|null};
export function tpexReadFailure(error:unknown,dataset:string):TpexQuoteAttempt{
 const e=error as any,code=typeof e?.code==='string'?e.code:typeof e?.message==='string'&&/^[A-Z][A-Z0-9_]{1,100}$/.test(e.message)?e.message:'TPEX_SOURCE_UNAVAILABLE';
 const status=typeof e?.upstreamStatus==='number'?e.upstreamStatus:typeof e?.httpStatus==='number'?e.httpStatus:Number(code.match(/HTTP_(\d{3})/)?.[1])||null;
 return {dataset,errorCode:code,httpStatus:status};
}
/** A missing optional dataset/cache/reference must not discard an independent quote.
 * Each hook must return a fully validated TPEx quote; identity is checked again here.
 */
export async function resolveTpexStockQuote(symbol:string,hooks:{online:()=>Promise<any>;monthly:()=>Promise<any>;native:()=>Promise<any>;retained:()=>Promise<any>}){
 const attempts:TpexQuoteAttempt[]=[];let online:any=null;
 const valid=(quote:any)=>{if(!quote)return null;const q=validateLiveQuote(quote);if(q.id!==symbol||q.market!=='上櫃'||q.canonical!==true&&!(q.provider==='mis-personal'&&q.quoteType==='official-live'&&q.canonical===false))throw Error('TPEX_QUOTE_IDENTITY_INVALID');return q;};
 for(const dataset of ['online','monthly','native','retained'] as const){
  try{const value=await hooks[dataset]();if(dataset==='online'){online=value?.online;const quote=valid(value?.quote);if(quote)return {quote,online,attempts};if(online?.errorCode)attempts.push({dataset:'quote:TPEx',errorCode:online.errorCode,httpStatus:online.httpStatus||null});}
   else{const quote=valid(value);if(quote){const metadata={...quote.onlineSource,mode:dataset==='monthly'?'official-stock-month':'historical-cache',networkSucceeded:dataset==='monthly',tradeDate:quote.tradeDate,source:quote.source,lastSuccessAt:quote.fetchedAt,httpStatus:dataset==='monthly'?200:attempts[0]?.httpStatus||null,errorCode:dataset==='monthly'?null:attempts[0]?.errorCode||null};return {quote:{...quote,onlineSource:metadata},online:metadata,attempts};}}
  }catch(e){attempts.push(tpexReadFailure(e,dataset==='monthly'?'rawPrice:TPEx-month':dataset==='online'?'quote:TPEx':dataset+':read-only-cache'));}
 }
 // Prefer a real official failure to an incidental cache/table error.
 const failure=attempts.find(a=>a.dataset.startsWith('quote:')||a.dataset.startsWith('rawPrice:'))||attempts[0]||{errorCode:'TPEX_QUOTE_NOT_PUBLISHED',httpStatus:null};
 const error=Object.assign(new MarketReaderError(failure.errorCode,503,failure.httpStatus),{attempts,datasetFailures:attempts});
 console.warn(JSON.stringify({event:'tpex_stock_quote_unavailable',symbol,market:'OTC',attempts,persisted:false}));throw error;
}
