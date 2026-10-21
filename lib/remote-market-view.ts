import {canonicalMarketRecord} from './canonical-market';
import {classificationFor} from './classification-snapshot';
import {heatmapMarket} from './heatmap-universe';
import {latestCompletedDate} from './data-integrity';
import catalog from './data/stocks.json';
import {RemoteMarketError,remotePublicationSummary,type RemotePublication} from './remote-market-reader';

export function remoteDailyQuote(publication:RemotePublication,symbol:string){
 const stock=catalog.stocks.find(s=>s.id===symbol),row=publication.rows.find(r=>r.symbol===symbol);
 if(stock?.market!=='上市'||!row)throw new RemoteMarketError('REMOTE_SYMBOL_NOT_PUBLISHED');
 return {id:symbol,market:'上市',price:row.close,open:row.open,high:row.high,low:row.low,volume:row.volume,turnoverValue:row.turnoverValue,previous:row.previousClose,previousTradeDate:row.previousTradeDate,change:row.change,changePct:row.changePercent,changePercent:row.changePercent,changeUnavailable:row.changeUnavailable,tradeDate:publication.date,
  // A completed-day display marker, not a claimed live tick or fetch timestamp.
  time:publication.date+'T14:30:00+08:00',fetchedAt:publication.updatedAt,quoteType:'official-daily',canonical:true,source:row.source,publication:remotePublicationSummary(publication)};
}
/** Retain every original history/indicator. A single day never becomes history. */
export function attachRemoteStock(data:any,publication:RemotePublication){
 const last=data.bars?.at(-1),technicalDate=last?.date;
 if(!technicalDate||technicalDate>publication.date)return data;
 const quote=remoteDailyQuote(publication,data.id);
 if(technicalDate===publication.date&&((['open','high','low','volume'] as const).some(k=>last[k]!==quote[k])||last.close!==quote.price))throw new RemoteMarketError('REMOTE_HISTORY_CONFLICT');
 return {...data,latestOfficialQuote:quote,latestPriceDate:publication.date,technicalDataDate:technicalDate,
  remoteMarket:{...remotePublicationSummary(publication),historyIntegrated:!!data.historyReadThrough?.verified,historyPersistence:data.historyReadThrough?.persistence||'stored',storedHistoryDate:data.historyReadThrough?.storedThrough||technicalDate,historyDate:technicalDate,historyGap:technicalDate<publication.date,indicatorState:technicalDate<publication.date?'historical-only':'aligned',missing:technicalDate<publication.date?['INTERVENING_TRADING_HISTORY_NOT_VERIFIED']:[]}};
}
/** In-memory presentation overlay only. Never persist/replace the Sites snapshot. */
export function remoteHeatmapView(base:any,publication:RemotePublication){
 const previousDate=base?.marketDates?.TWSE||base?.marketCoverage?.TWSE?.date||null;
 const summary=remotePublicationSummary(publication);
 if(previousDate&&previousDate>=publication.date)return {...base,remoteMarket:{...summary,applied:false,reason:'EXISTING_SNAPSHOT_SAME_OR_NEWER'}};
 let rejected=0;
 const stocks=publication.rows.flatMap(row=>{
  if(!catalog.stocks.some(s=>s.id===row.symbol&&s.market==='上市')){rejected++;return [];}
  const record=canonicalMarketRecord({...row,fetchedAt:publication.updatedAt},{symbol:row.symbol,tradeDate:publication.date});
  if(record.status==='invalid'){rejected++;return [];}
  return [{...classificationFor(row.symbol),...record,dataDate:publication.date,stale:publication.date<latestCompletedDate(),referenceStatus:record.changeUnavailable?'unavailable':'verified',remotePublication:{protocol:summary.protocol,rootHash:summary.rootHash,verified:true}}];
 });
 const retained=(base?.stocks||[]).filter((s:any)=>heatmapMarket(s.market)!=='TWSE');
 const all=[...stocks,...retained].sort((a,b)=>b.turnoverValue-a.turnoverValue||a.symbol.localeCompare(b.symbol));
 const marketCoverage={...base?.marketCoverage,TWSE:{date:publication.date,count:stocks.length,rejectedCount:rejected,completeness:'partial',source:'TWSE 官方已發布快照',changeUnavailableCount:stocks.filter(s=>s.changeUnavailable).length,recordCount:publication.recordCount}};
 const marketDates={...base?.marketDates,TWSE:publication.date},dates=Object.values(marketDates).filter((d):d is string=>typeof d==='string');
 return {...base,stocks:all,count:all.length,source:'TWSE／TPEx 已發布可信快照（分市場日期；partial）',dataDate:dates.sort().at(-1),marketDates,marketCoverage,mixedDates:new Set(dates).size>1,marketTurnover:all.reduce((n,s)=>n+s.turnoverValue,0),fetchedAt:publication.updatedAt,
  remoteMarket:{...summary,applied:true,retainedSnapshotDate:previousDate,previousSnapshotOverwritten:false,missing:[...(stocks.some(s=>s.changeUnavailable)?['DATED_PREVIOUS_CLOSE_UNAVAILABLE']:[]),'TPEx_NOT_PUBLISHED_BY_REMOTE_SERVICE']}};
}
