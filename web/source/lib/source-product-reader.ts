import {isEtfSymbol} from './catalog';
import {registerNasEtfs} from './nas-daily-prices';
import {nasSourceFreshness} from './nas-source-freshness';
import {readNasMarketSnapshot} from './nas-market-snapshot';
import {nasReadDiagnostic} from './nas-read-context';
import {ensurePersonalStockIdentity} from './personal-stock-universe';
import {probeFugleOtc} from './source-fugle-otc';
import catalog from './stock-universe';
import {pagesStockResource} from './market-reader-source';
import {MarketReaderError,readerError,symbolResource,type MarketResource} from './market-reader-protocol';
import {jsonUtf8} from './json-response';
import {RemoteMarketError} from './remote-market-reader';

/** Browser reads use the same official-read-through implementation as the signed BFF.
 * No legacy API handler, member mutation or Writer dispatch is used. */
export function productMarketResource(url:URL):MarketResource|null{
 const resources:Record<string,MarketResource>={
  '/api/search':'search','/api/market-heatmap':'heatmap','/api/data-status':'status',
  '/api/market-flow':url.searchParams.get('mode')==='history'?'flow-history':'flow-summary',
  '/api/star-map':'star-map','/api/stock-summary':'summary',
  '/api/stock':url.searchParams.get('revenueHistory')==='1'?'revenue':url.searchParams.get('history')==='1'?'history':url.searchParams.get('secondary')==='1'?'secondary':'stock',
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
 if(resource==='status'&&url.searchParams.get('audit')==='freshness')return jsonUtf8(await nasSourceFreshness(),{headers:{'Cache-Control':'private, no-store'}});
 const symbol=url.searchParams.get('id')||url.searchParams.get('symbol')||'';
 if(!['stock','quote','summary','secondary','history'].includes(resource)&&/^[1-9]\d{3}$/.test(symbol)&&!catalog.stocks.some(s=>s.id===symbol))await ensurePersonalStockIdentity(symbol);
 if(isEtfSymbol(symbol)&&!catalog.stocks.some(s=>s.id===symbol))await registerNasEtfs();
 if((symbolResource(resource)||resource==='etf'&&symbol)&&!catalog.stocks.some(s=>s.id===symbol))throw new MarketReaderError('MARKET_READER_SYMBOL_INVALID',400);
 if(url.pathname==='/api/institutional'&&url.searchParams.has('market')&&url.searchParams.get('market')!==(catalog.stocks.find(s=>s.id===symbol)?.market==='上櫃'?'TPEx':'TWSE'))throw new MarketReaderError('MARKET_READER_MARKET_INVALID',400);
 if(url.searchParams.has('capability')){if(request.method!=='GET'||url.pathname!=='/api/quote'||symbol!=='6173'||url.searchParams.get('capability')!=='fugle-otc')throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);return jsonUtf8(await probeFugleOtc(),{headers:{'Cache-Control':'private, no-store'}});}
 if(resource==='heatmap')try{return jsonUtf8(await readNasMarketSnapshot(url.searchParams.get('refresh')==='1'),{headers:{'Cache-Control':'private, no-store','X-Stock-Lens-Read-Only':'nas-r2-market'}});}catch{}
 const result=await pagesStockResource(resource,symbol,url.searchParams);
 const r2=nasReadDiagnostic(symbol);let data=result.data;
 if(r2&&data&&typeof data==='object'&&!Array.isArray(data))data={...data,providerStatus:{...data.providerStatus,institutional:{...data.providerStatus?.institutional,source:r2.errorCode?data.providerStatus?.institutional?.source||data.datasets?.institutional?.source||'NAS R2 / existing fallback':'NAS R2 / '+r2.market+' official institutional',records:data.institutionalHistory?.length||data.providerStatus?.institutional?.records||0,r2}}};
 return jsonUtf8(data,{headers:{'Cache-Control':'private, no-store','X-Stock-Lens-Read-Only':'official-read-through-no-d1-writes'}});
 }catch(error){console.warn(JSON.stringify({event:'stock_product_rejected',path:new URL(request.url).pathname,symbol:/^\d{4,6}$/.test(new URL(request.url).searchParams.get('id')||'')?new URL(request.url).searchParams.get('id'):null,errorCode:error instanceof RemoteMarketError?error.code:error instanceof MarketReaderError?error.code:'MARKET_READER_UNAVAILABLE',httpStatus:error instanceof MarketReaderError?error.status:503,datasetFailures:error instanceof MarketReaderError?error.datasetFailures:undefined}));const response=readerError(error instanceof RemoteMarketError?new MarketReaderError(error.code,503,error.httpStatus):error);
 // Only internally constructed numeric timing/status metadata; never echo an
 // upstream body, error.message, request headers or authentication material.
 if(error instanceof RemoteMarketError&&error.timing)return jsonUtf8({...await response.json(),readerTiming:error.timing},{status:response.status,headers:response.headers});
 return response;}}
