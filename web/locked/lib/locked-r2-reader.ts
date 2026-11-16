import {publishedMarketResource} from './market-reader-source';
import {readNasMarketSnapshot} from './nas-market-snapshot';
import {validateLiveQuote} from './live-market';
import {withStockAnalysisData} from './stock-analysis-data';
import {latestCompletedDate} from './data-integrity';
import catalog,{registerStockIdentity} from './stock-universe';
import type {MarketResource} from './market-reader-protocol';
import {MarketReaderError} from './market-reader-protocol';
/** Trusted in-process data engine; no external Source, credential transfer or public route. */
export async function readDirectR2(resource:MarketResource,symbol:string,options:Record<string,string>){
 let result:any;
 if(['quote','summary'].includes(resource)){
  const snapshot=await readNasMarketSnapshot(options.refresh==='1'),row=snapshot.stocks.find(r=>r.symbol===symbol);if(!row||row.close===null)throw new MarketReaderError('R2_STOCK_QUOTE_UNAVAILABLE',503);
  const market=row.market==='TPEx'?'上櫃':'上市';registerStockIdentity({id:symbol,name:row.name,market,identitySource:'NAS R2 market root'});
  const quote=validateLiveQuote({id:symbol,name:row.name,market,price:row.close,open:row.open,high:row.high,low:row.low,volume:row.volume,tradeDate:row.tradeDate,time:row.tradeDate+'T14:30:00+08:00',source:row.source,provider:'nas-r2',quoteType:'official-daily',canonical:true,changeComparisonOnly:row.changeComparisonOnly===true,previous:row.previousTradeDate?(row.previousClose??row.previous):null,previousTradeDate:row.previousTradeDate||null,fetchedAt:snapshot.fetchedAt});
  result={data:resource==='quote'?quote:withStockAnalysisData({id:symbol,name:row.name,market,bars:[],quote,latestOfficialQuote:quote,summaryOnly:true,source:row.source}),effectiveDate:row.tradeDate,snapshotUpdatedAt:Date.parse(snapshot.fetchedAt)};
 }else result=await publishedMarketResource(resource,symbol,new URLSearchParams(options));
 const date=result.effectiveDate,entitlementDate=!symbol?null:resource==='revenue'?latestCompletedDate():date&&date>latestCompletedDate()?latestCompletedDate():date;
 return {...result,entitlementDate,transport:'direct-r2-binding'};
}
