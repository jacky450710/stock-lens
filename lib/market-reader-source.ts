import {marketReaderEnvironment} from './site-mode';
import hosting from '../.openai/hosting.json';
import catalog from './data/stocks.json';
import {readSnapshot} from './server-snapshot';
import {readFullHeatmap} from './heatmap-snapshot-reader';
import {CLASSIFICATION_VERSION} from './market-themes';
import {MARKET_RECORD_VERSION} from './canonical-market';
import {detailSnapshot} from './v2-data';
import {updateStatus} from './premium-data-update';
import {assertDataset} from './dataset-validation';
import {assertIntradayPublication} from './intraday-candles';
import {MARKET_READER_SOURCE_ID,MARKET_READER_CLIENT_ID,MARKET_READER_PATH,MARKET_READER_VERSION,resourceValid,symbolResource,readerMac,macEqual,readerRequestText,MarketReaderError,readerError,type MarketResource} from './market-reader-protocol';
/** No provider fetches, writes, materialization or refresh/background tasks here. */
export async function publishedMarketResource(resource:MarketResource,symbol:string){
 const key=resource==='heatmap'?`market-heatmap:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2`
 :resource.startsWith('flow-')?`market-flow:${resource==='flow-summary'?'summary':'history'}:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2:anomaly-v1:leaders-v2`
 :resource==='star-map'?'star-map:complete:v2':resource==='intraday'?'intraday60:'+symbol
 :resource==='quote'?'live-quote:'+symbol:'stock:'+symbol;
 if(resource==='search')return {data:{stocks:catalog.stocks,partial:false,source:'source-controlled stock catalog'},effectiveDate:null,snapshotUpdatedAt:null};
 if(resource==='status')return {data:await updateStatus(),effectiveDate:null,snapshotUpdatedAt:null};
 const saved=await readSnapshot<any>(key,true);
 if(resource==='heatmap'){const data=await readFullHeatmap(saved);if(!data?.stocks?.length)throw new MarketReaderError('MARKET_READER_SNAPSHOT_MISSING');return {data,effectiveDate:data.dataDate,snapshotUpdatedAt:data.fetchedAt};}
 if(!saved)throw new MarketReaderError('MARKET_READER_SNAPSHOT_MISSING');
 const data=saved.data;
 if(['stock','secondary','history'].includes(resource)){
  if(data.id!==symbol||data.bars?.length<60)throw new MarketReaderError('MARKET_READER_STOCK_INVALID');
  assertDataset('rawPrice',data.bars,{symbol,market:data.market});
  const detail=await detailSnapshot(data);
  if(detail.datasets?.rawPrice?.validation?.valid===false||detail.datasets?.rawPrice?.validation?.publicationFailed)throw new MarketReaderError('MARKET_READER_STOCK_INVALID');
  if(resource==='history')return {data:{symbol,raw:data.bars,adjusted:detail.adjustedBars,adjustmentStatus:detail.adjustedBars?'VALIDATED':'BUILDING',adjustmentVersion:detail.adjustmentVersion,latestDataDate:data.bars.at(-1).date},effectiveDate:data.bars.at(-1).date,snapshotUpdatedAt:saved.updatedAt};
  // Retain actual published dates. Never run the Source refresh/detail ETL.
  return {data:{...detail,needsRevalidation:false,needsInstitutionalRefresh:false,needsRevenueRefresh:false,needsNewsRefresh:false,cacheStatus:'source-published',readOnlySource:true},effectiveDate:data.bars.at(-1).date,snapshotUpdatedAt:saved.updatedAt};
 }
 if(resource==='intraday'){assertIntradayPublication(data);if(data.symbol!==symbol)throw new MarketReaderError('MARKET_READER_SYMBOL_INVALID');}
 if(resource==='quote'&&(data.id!==symbol||!Number.isFinite(data.price)||data.price<=0))throw new MarketReaderError('MARKET_READER_QUOTE_INVALID');
 return {data,effectiveDate:saved.dataDate,snapshotUpdatedAt:saved.updatedAt};
}
export async function marketReaderResponse(request:Request){try{
 const vars=marketReaderEnvironment() as any,url=new URL(request.url);
 if(request.method!=='GET')throw new MarketReaderError('MARKET_READER_METHOD_REJECTED',405);
 if(hosting.project_id!==MARKET_READER_SOURCE_ID||vars.MARKET_READER_V2_ENABLED!=='1'||vars.PREMIUM_DATA_UPSTREAM)throw new MarketReaderError('MARKET_READER_DISABLED',503);
 const secret=vars.MARKET_READER_V2_SECRET;
 if(typeof secret!=='string'||secret.length<32)throw new MarketReaderError('MARKET_READER_CONFIGURATION_MISSING');
 const client=request.headers.get('X-Market-Reader-Client'),time=request.headers.get('X-Market-Reader-Time')||'',nonce=request.headers.get('X-Market-Reader-Nonce')||'';
 const signature=request.headers.get('X-Market-Reader-Signature')||'';
 if(client!==MARKET_READER_CLIENT_ID||!/^\d{13}$/.test(time)||Math.abs(Date.now()-Number(time))>30000||!/^[-a-zA-Z0-9]{16,80}$/.test(nonce)||!macEqual(signature,await readerMac(secret,readerRequestText(time,nonce,url.pathname+url.search))))throw new MarketReaderError('MARKET_READER_UNAUTHORIZED',403);
 if(url.pathname!==MARKET_READER_PATH||[...url.searchParams.keys()].some(k=>!['resource','symbol'].includes(k)))throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);
 const resource=url.searchParams.get('resource'),symbol=url.searchParams.get('symbol')||'';
 if(!resourceValid(resource)||symbolResource(resource)&&!catalog.stocks.some(s=>s.id===symbol)||!symbolResource(resource)&&symbol)throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);
 const result=await publishedMarketResource(resource,symbol);
 const text=JSON.stringify({protocol:MARKET_READER_VERSION,sourceSiteId:MARKET_READER_SOURCE_ID,clientSiteId:MARKET_READER_CLIENT_ID,resource,symbol,...result});
 if(new TextEncoder().encode(text).byteLength>6000000)throw new MarketReaderError('MARKET_READER_RESPONSE_TOO_LARGE');
 return new Response(text,{headers:{'Content-Type':'application/json','Cache-Control':'private, no-store','X-Market-Reader-Signature':await readerMac(secret,nonce+'\n'+text)}});
 }catch(error){return readerError(error);}}
