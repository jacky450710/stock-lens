import catalog from './data/stocks.json';
import {publishedMarketResource} from './market-reader-source';
import {MarketReaderError,readerError,symbolResource,type MarketResource} from './market-reader-protocol';
import {jsonUtf8} from './json-response';
import {RemoteMarketError} from './remote-market-reader';

/** Browser reads use the same published-only implementation as the signed BFF.
 * No legacy API handler, provider, refresh, member or Writer dispatch is used. */
export function productMarketResource(url:URL):MarketResource|null{
 const resources:Record<string,MarketResource>={
  '/api/search':'search','/api/market-heatmap':'heatmap','/api/data-status':'status',
  '/api/market-flow':url.searchParams.get('mode')==='history'?'flow-history':'flow-summary',
  '/api/star-map':'star-map','/api/stock-summary':'stock',
  '/api/stock':url.searchParams.get('history')==='1'?'history':url.searchParams.get('secondary')==='1'?'secondary':'stock',
  '/api/intraday':'intraday','/api/quote':'quote','/api/stock-news':'news',
  '/api/peer-pe':'peer-pe','/api/institutional-anomaly':url.searchParams.get('symbol')?'anomaly-stock':'anomalies',
  '/api/etf-flow':'etf','/api/institutional':'institutional','/api/diagnostics':'diagnostics',
 };
 return Object.hasOwn(resources,url.pathname)?resources[url.pathname]:null;
}
export async function productMarketResponse(request:Request){try{
 const url=new URL(request.url),resource=productMarketResource(url);
 if(!resource)throw new MarketReaderError('MARKET_READER_RESOURCE_NOT_ENABLED',404);
 if(!['GET','HEAD'].includes(request.method)&&!(url.pathname==='/api/stock'&&request.method==='POST'))throw new MarketReaderError('MARKET_READER_METHOD_REJECTED',405);
 // The existing UI uses POST for analysis. This branch only reads a publication;
 // it never dispatches the former POST refresh/ETL implementation.
 if(request.method==='POST'&&(request.headers.get('origin')!==url.origin||Number(request.headers.get('content-length')||0)>0||request.body))throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',403);
 const symbol=url.searchParams.get('id')||url.searchParams.get('symbol')||'';
 if((symbolResource(resource)||resource==='etf'&&symbol)&&!catalog.stocks.some(s=>s.id===symbol))throw new MarketReaderError('MARKET_READER_SYMBOL_INVALID',400);
 if(url.pathname==='/api/institutional'&&url.searchParams.has('market')&&url.searchParams.get('market')!==(catalog.stocks.find(s=>s.id===symbol)?.market==='上櫃'?'TPEx':'TWSE'))throw new MarketReaderError('MARKET_READER_MARKET_INVALID',400);
 const result=await publishedMarketResource(resource,symbol,url.searchParams);
 const data=url.pathname==='/api/stock-summary'?{id:result.data.id,name:result.data.name,market:result.data.market,source:result.data.source,bars:result.data.bars.slice(-2),priceDataDate:result.effectiveDate,quote:result.data.latestOfficialQuote,latestPriceDate:result.data.latestPriceDate,remoteMarket:result.data.remoteMarket}:result.data;
 return jsonUtf8(data,{headers:{'Cache-Control':'private, no-store','X-Stock-Lens-Read-Only':'published-only'}});
 }catch(error){const response=readerError(error instanceof RemoteMarketError?new MarketReaderError(error.code,503,error.httpStatus):error);
 // Only internally constructed numeric timing/status metadata; never echo an
 // upstream body, error.message, request headers or authentication material.
 if(error instanceof RemoteMarketError&&error.timing)return jsonUtf8({...await response.json(),readerTiming:error.timing},{status:response.status,headers:response.headers});
 return response;}}
