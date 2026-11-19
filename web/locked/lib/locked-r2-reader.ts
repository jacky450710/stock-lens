import {pagesStockResource} from './market-reader-source';
import {latestCompletedDate} from './data-integrity';
import type {MarketResource} from './market-reader-protocol';
/** Trusted in-process data engine; no external Source, credential transfer or public route. */
export async function readDirectR2(resource:MarketResource,symbol:string,options:Record<string,string>){
 const result=await pagesStockResource(resource,symbol,new URLSearchParams(options));
 const date=result.effectiveDate,entitlementDate=!symbol?null:resource==='revenue'?latestCompletedDate():date&&date>latestCompletedDate()?latestCompletedDate():date;
 return {...result,entitlementDate,transport:'direct-r2-binding'};
}
