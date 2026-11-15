import {officialTradingCalendar} from './official-institutional-page';
import {priceIntegrity,validDate,latestCompletedDate} from './data-integrity';
import {tpexDatedReference,tpexOfficialHistory,tpexMonthlyLatest} from './tpex-quote-history';
/** The retained heatmap row is reusable only with the same complete official OHLCV identity. */
export function tpexHeatmapQuote(row:any,symbol:string){
 if(row?.symbol!==symbol||row?.market!=='上櫃'||!/^TPEx|^櫃買/.test(row.source||'')||!validDate(row.tradeDate)||row.tradeDate>latestCompletedDate()||row.validation?.valid===false||row.status==='invalid')throw Error('TPEX_SHARED_QUOTE_UNTRUSTED');
 const r=priceIntegrity({...row,change:null,changePct:null,changePercent:null},{symbol,market:'上櫃',tradeDate:row.tradeDate});
 if(!Number.isSafeInteger(r.volume)||!Number.isSafeInteger(r.turnoverValue)||r.turnoverValue<0)throw Error('TPEX_SHARED_QUOTE_UNITS_INVALID');
 return {id:symbol,name:row.name,market:'上櫃',price:r.close,open:r.open,high:r.high,low:r.low,volume:r.volume,turnoverValue:r.turnoverValue,previous:r.previousClose,previousTradeDate:r.previousTradeDate,change:r.change,changePct:r.changePercent,changePercent:r.changePercent,changeUnavailable:r.changeUnavailable,tradeDate:r.tradeDate,time:r.tradeDate+'T14:30:00+08:00',fetchedAt:row.fetchedAt||null,source:r.source,quoteType:'official-daily',canonical:true,publication:{protocol:'sites-retained-heatmap-v1',date:r.tradeDate,verified:true,persisted:false}};
}
export async function referenceTpexQuote(quote:any){const bars=await tpexOfficialHistory(quote.id,quote.tradeDate,false),current=bars.find(r=>r.date===quote.tradeDate),prior=bars.filter(r=>r.date<quote.tradeDate).at(-1);if(!current||current.close!==quote.price||['open','high','low','volume'].some(k=>current[k]!==quote[k]))throw Error('TPEX_HISTORY_QUOTE_CONFLICT');const expected=(await officialTradingCalendar(quote.tradeDate)).dates.at(-2);if(prior?.date!==expected)return quote;const ref=tpexDatedReference({...current,tradeDate:quote.tradeDate},prior);if(!ref.previousTradeDate)return quote;return {...quote,previous:ref.previousClose,previousTradeDate:ref.previousTradeDate,change:ref.change,changePct:ref.changePercent,changePercent:ref.changePercent,changeUnavailable:false,previousSource:ref.previousSource};}

export async function tpexMonthlyQuote(symbol:string,name:string){
 const bars=await tpexMonthlyLatest(symbol,latestCompletedDate()),last=bars.at(-1);if(!last)return null;
 // Previous-session validation is optional enrichment, not a prerequisite for OHLCV.
 let ref=last;try{const calendar=await officialTradingCalendar(last.date),priorDate=calendar.dates.at(-2),prior=bars.find((r:any)=>r.date===priorDate);if(prior)ref=tpexDatedReference({...last,tradeDate:last.date},prior);}catch{console.info(JSON.stringify({event:'tpex_quote_reference_unavailable',symbol,date:last.date,errorCode:'TPEX_PREVIOUS_SESSION_UNVERIFIED',persisted:false}));}
 return tpexHeatmapQuote({...ref,symbol,market:'上櫃',name,tradeDate:last.date,source:'TPEx 官方個股歷史行情',fetchedAt:new Date().toISOString()},symbol);
}
