import catalog from './data/stocks.json';
import {classificationFor} from './classification-snapshot';
import {INDUSTRY_FILTERS,matchesIndustry,TAXONOMY_VERSION} from './industry-classification';
export const HEATMAP_UNIVERSE_VERSION='premium-heatmap-v26';
export const HEATMAP_PREFERENCES_KEY='stock-lens-heatmap-view-v26';
export type HeatmapLimit=50|100|200|'all';
export type HeatmapMarket='all'|'TWSE'|'TPEx';
export const heatmapMarket=(market:unknown)=>market==='TWSE'||market==='上市'?'TWSE':market==='TPEx'||market==='TPEX'||market==='上櫃'?'TPEx':null;
export function heatmapPreferences(value:any){return {limit:([50,100,200,'all'] as unknown[]).includes(value?.limit)?value.limit as HeatmapLimit:100 as HeatmapLimit,market:(['all','TWSE','TPEx'] as unknown[]).includes(value?.market)?value.market as HeatmapMarket:'all' as HeatmapMarket};}
export function heatmapClassification(row:any){
 const saved=row.classificationVersion===TAXONOMY_VERSION&&row.symbol&&row.sourceReferences?.length&&row.industryInformationStatus!=='unavailable';
 const reviewed=classificationFor(row.symbol);
 // A partial stored classification must not erase the current cited product/theme evidence.
 return reviewed.classificationStatus==='verified'?reviewed:saved?row:reviewed;
}
export function prepareHeatmapUniverse(rows:unknown){
 const unique=new Map<string,any>();
 for(const row of Array.isArray(rows)?rows:[]){
  if(!row||typeof row!=='object')continue;
  // Published OHLCV without a dated previous close remains usable as turnover,
  // not as a fabricated 0% move. Only the verified Reader integration marks it.
  const nasUnpriced=row.changePercent===null&&row.nasMarketProof?.verified===true&&row.nasMarketProof?.protocol==='nas-market-v1'&&/^[a-f0-9]{64}$/.test(row.nasMarketProof?.rootHash||'')&&Number.isFinite(row.close)&&row.close>0;
  const unpricedChange=nasUnpriced||row.changePercent===null&&row.changeUnavailable===true&&row.referenceStatus==='unavailable'&&(row.remotePublication?.verified===true&&row.remotePublication?.protocol==='stock-lens-market-reader-v1'&&/^[a-f0-9]{64}$/.test(row.remotePublication?.rootHash||'')||row.estimateVerification?.verified===true&&row.estimateVerification?.protocol==='owner-estimated-heatmap-v1'&&/^[a-f0-9]{64}$/.test(row.estimateVerification?.rootHash||'')||row.officialOnline?.verified===true&&row.officialOnline?.protocol==='sites-official-online-v1'&&/^[a-f0-9]{64}$/.test(row.officialOnline?.rootHash||''))&&['open','high','low','close','volume'].every(k=>Number.isFinite(row[k]))&&row.low>0&&row.open>0&&row.close>0&&row.high>=Math.max(row.open,row.close)&&row.low<=Math.min(row.open,row.close)&&row.volume>=0;
  if(!/^\d{4,6}$/.test(String(row.symbol))||String(row.symbol).startsWith('0')||!heatmapMarket(row.market)||!Number.isFinite(row.turnoverValue)||row.turnoverValue<=0||!Number.isFinite(row.changePercent)&&!unpricedChange||row.status==='invalid'||row.status==='dataUnavailable'&&!unpricedChange||row.validation?.valid===false||row.validation?.publicationFailed)continue;
  const prior=unique.get(row.symbol);if(prior&&(prior.tradeDate||prior.dataDate||'')>(row.tradeDate||row.dataDate||''))continue;
  const c=heatmapClassification(row);unique.set(row.symbol,{...row,...c,symbol:String(row.symbol),name:typeof row.name==='string'&&row.name?row.name:c.companyName||c.name||String(row.symbol),market:heatmapMarket(row.market),primarySector:c.primaryIndustry||c.officialSector||'其他／待分類'});
 }
 return [...unique.values()].sort((a,b)=>b.turnoverValue-a.turnoverValue||a.symbol.localeCompare(b.symbol));
}
export function heatmapSelection(universe:any[],filter:string,market:HeatmapMarket,limit:HeatmapLimit,focus:string|null=null){
 const eligible=universe.filter(s=>(market==='all'||s.market===market)&&matchesIndustry(s,filter)).map(s=>({...s,primarySector:filter.startsWith('fine:')?filter.slice(5):filter.startsWith('official:')?s.officialSector||'其他／待分類':s.primaryIndustry||s.officialSector||'其他／待分類'})).filter(s=>!focus||s.primarySector===focus);
 const stocks=limit==='all'?eligible:eligible.slice(0,limit);
 return {stocks,eligibleCount:eligible.length,turnover:stocks.reduce((n,s)=>n+s.turnoverValue,0),eligibleTurnover:eligible.reduce((n,s)=>n+s.turnoverValue,0)};
}
export function heatmapIndustryFilters(universe:any[]){
 const known=new Set(INDUSTRY_FILTERS.map(f=>f.id)),extra:string[]=[];
 for(const c of universe)if(c.classificationStatus==='verified')for(const name of [c.primaryIndustry,...(Array.isArray(c.secondaryIndustries)?c.secondaryIndustries:[])])if(typeof name==='string'&&name&&!known.has('fine:'+name)){known.add('fine:'+name);extra.push(name);}
 return [...INDUSTRY_FILTERS,...extra.sort().map(name=>({id:'fine:'+name,label:name}))];
}
export function heatmapDateNotice(stocks:any[],market:HeatmapMarket){
 const dates=Object.fromEntries((['TWSE','TPEx'] as const).map(m=>[m,[...new Set(stocks.filter(s=>s.market===m).map(s=>s.tradeDate||s.dataDate).filter(Boolean))].sort()]));
 const chosen=market==='all'?['TWSE','TPEx']:[market],labels=chosen.map(m=>(m==='TWSE'?'上市':'上櫃')+' '+((dates[m]||[]).join('／')||'尚無可信資料'));
 const allDates=chosen.flatMap(m=>dates[m]||[]),mixed=new Set(allDates).size>1,partial=chosen.some(m=>!dates[m]?.length);
 return {dates,mixed,partial,label:labels.join('｜'),warning:mixed?'不同交易日的分市場觀察池，非同日完整市場排行。':partial?'目前僅有部分市場可信資料，未以缺值補零。':null};
}

/** Classification identities only: missing quotes never become fabricated heatmap rows. */
export function heatmapIndustryAvailability(universe:any[],filter:string,market:HeatmapMarket){
 if(filter==='all')return null;
 const matches=catalog.stocks.filter(s=>!s.id.startsWith('0')&&matchesIndustry(classificationFor(s.id),filter));
 const selected=matches.filter(s=>market==='all'||heatmapMarket(s.market)===market);
 const available=new Set(universe.filter(s=>market==='all'||s.market===market).map(s=>s.symbol));
 const missing=selected.filter(s=>!available.has(s.id));
 const otherMarket=matches.length-selected.length;
 return {reviewedCount:matches.length,selectedMarketCount:selected.length,missingQuoteCount:missing.length,otherMarketCount:otherMarket,
  message:!matches.length?'此分類的公司業務證據尚待補齊，不能判定真正為 0 檔。':!selected.length?'已覆核公司屬於其他市場；目前保留所選市場範圍。':missing.length?`此分類已覆核 ${selected.length} 檔，其中 ${missing.length} 檔尚缺所選市場的可信行情。`:null};
}
