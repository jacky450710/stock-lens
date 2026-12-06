import {pagesStockResource} from './market-reader-source';
import {stockIdentity} from './stock-universe';
import {readNasStockPublication} from './nas-market-snapshot';
import {latestCompletedDate} from './data-integrity';
import type {MarketResource} from './market-reader-protocol';
/** Trusted in-process data engine; no external Source, credential transfer or public route. */
export async function readDirectR2(resource:MarketResource,symbol:string,options:Record<string,string>){
 const result=await pagesStockResource(resource,symbol,new URLSearchParams(options));
 // Member access follows the stock analysis session, even when a headline is older or absent.
 if(resource==='news'){
  const market=stockIdentity(symbol)?.market;
  const publication=market==='上市'||market==='上櫃'?await readNasStockPublication(symbol,market).catch(()=>null):null;
  return {...result,entitlementDate:publication?.quote?.tradeDate||latestCompletedDate(),transport:'direct-r2-binding'};
 }
 const date=result.effectiveDate,entitlementDate=!symbol?null:resource==='revenue'?latestCompletedDate():date&&date>latestCompletedDate()?latestCompletedDate():date;
 return {...result,entitlementDate,transport:'direct-r2-binding'};
}
