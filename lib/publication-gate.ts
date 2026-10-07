import {validateLiveQuote} from './live-market';
import {validateUniverse,validatePair} from './etf-model';
import {INTEGRITY_VERSION,latestCompletedDate,numberOrNull,priceIntegrity,validDate,sourcePriority} from './data-integrity';
export const PUBLICATION_VERSION='publication-v1';
export type DatasetKind='rawPrice'|'adjustedPrice'|'institutional'|'valuation'|'revenue'|'news';
export type Validation={valid:boolean;complete:boolean;ratio:number;reason:string|null;version:string;publicationFailed?:boolean};
const result=(valid:boolean,complete:boolean,ratio:number,reason:string|null=null):Validation=>({valid,complete,ratio:valid?Math.max(0,Math.min(1,ratio)):0,reason,version:PUBLICATION_VERSION});
const dateOK=(d:unknown)=>typeof d==='string'&&validDate(d)&&d<=latestCompletedDate();
export function validateDataset(kind:DatasetKind,value:any,context:{symbol?:string;market?:string;raw?:any[];source?:string|null}={}):Validation{
 try{
  if(value===null||value===undefined)return result(false,false,0,'DATASET_MISSING');
  if(kind==='rawPrice'){
   const rows=Array.isArray(value)?value:value.bars;if(!rows?.length)throw Error('PRICE_HISTORY_EMPTY');
   const dates=new Set();
   for(const r of rows){const normalized=priceIntegrity({...r,symbol:r.symbol||context.symbol,market:r.market||context.market},{symbol:context.symbol,tradeDate:r.date});if(dates.has(r.date))throw Error('PRICE_DUPLICATE_DATE');dates.add(r.date);if(r.changePct!=null&&(normalized.changePct===null||Math.abs(r.changePct-normalized.changePct)>1e-6))throw Error('PRICE_PERCENT_MISMATCH');if(r.change!==null&&r.change!==undefined&&(normalized.change===null||Math.abs(r.change-normalized.change)>1e-6))throw Error('PRICE_CHANGE_MISMATCH');}
   if(rows.some((r:any,i:number)=>i>0&&r.date<=rows[i-1].date))throw Error('PRICE_HISTORY_NOT_ORDERED');
   const map=new Map(rows.map((r:any)=>[r.date,r]));for(const r of rows){const p:any=map.get(r.previousTradeDate);if(p&&Math.abs(p.close-r.previousClose)>1e-6)throw Error('PRICE_PREVIOUS_CLOSE_MISMATCH');}
   const last=rows.at(-1),complete=last.integrityVersion===INTEGRITY_VERSION&&!!last.previousTradeDate&&!last.changeUnavailable;
   return result(true,complete,complete?1:.5,complete?null:'PRICE_REFERENCE_PARTIAL');
  }
  if(kind==='adjustedPrice'){
   const rows=Array.isArray(value)?value:value.adjusted,raw=context.raw||value.raw;if(!rows?.length)throw Error('ADJUSTED_HISTORY_EMPTY');
   const dates=new Set();let revision:string|null=null;
   for(const r of rows){if(context.symbol&&r.symbol&&r.symbol!==context.symbol)throw Error('ADJUSTED_SYMBOL_MISMATCH');if(!dateOK(r.date)||dates.has(r.date))throw Error('ADJUSTED_DATE_INVALID');dates.add(r.date);
    if(![r.open,r.high,r.low,r.close,r.volume].every(Number.isFinite)||r.open<=0||r.close<=0||r.low<=0||r.high<Math.max(r.open,r.close)||r.low>Math.min(r.open,r.close)||r.volume<0)throw Error('ADJUSTED_OHLCV_INVALID');
    const factor=r.adjustmentFactor??r.adjustment_factor;if(!Number.isFinite(factor)||factor<=0)throw Error('ADJUSTED_FACTOR_INVALID');
    const rev=r.corporateActionRevision||r.corporate_action_revision||value.revision;if(!rev||revision&&rev!==revision)throw Error('ADJUSTED_REVISION_INVALID');revision=rev;
   }
   if(!raw?.length)return result(true,false,.5,'ADJUSTED_RAW_REFERENCE_MISSING');
   const byDate=new Map(rows.map((r:any)=>[r.date,r]));
   for(const r of raw){const a:any=byDate.get(r.date);if(!a||a.volume!==r.volume||['open','high','low','close'].some(k=>Math.abs(a[k]-r[k]*(a.adjustmentFactor??a.adjustment_factor))>.001))throw Error('ADJUSTED_RAW_MISMATCH');}
   const last:any=byDate.get(raw.at(-1).date);if((last.adjustmentFactor??last.adjustment_factor)!==1||last.close!==raw.at(-1).close)throw Error('ADJUSTED_LATEST_CHANGED');
   return result(true,true,1);
  }
  if(kind==='institutional'){
   const rows=Array.isArray(value)?value:value.days||value.canonicalDays||value.rows;if(!rows?.length)throw Error('INSTITUTIONAL_HISTORY_EMPTY');const seen=new Set();let complete=0;
   for(const r of rows){const symbol=r.symbol||r.id||context.symbol;if(symbol&&(!/^\d{4,6}$/.test(symbol)||context.symbol&&symbol!==context.symbol))throw Error('INSTITUTIONAL_SYMBOL_MISMATCH');const date=r.date||r.tradeDate,key=(r.symbol||r.id||context.symbol||'')+':'+date;if(!dateOK(date)||seen.has(key))throw Error('INSTITUTIONAL_DATE_INVALID');seen.add(key);
    const values=[r.foreign,r.trust??r.investmentTrust,r.dealer,r.total??r.totalInstitutional];if(values.some(n=>n!==null&&n!==undefined&&!Number.isFinite(n)))throw Error('INSTITUTIONAL_VALUE_INVALID');
    if(values.every(Number.isFinite)){if(Math.abs(values[0]+values[1]+values[2]-values[3])>1e-6)throw Error('INSTITUTIONAL_TOTAL_MISMATCH');complete++;}
   }
   if(!rows.some((r:any)=>[r.foreign,r.trust,r.dealer].some(Number.isFinite)))throw Error('INSTITUTIONAL_VALUES_EMPTY');
   const full=complete===rows.length&&complete>=40;return result(true,full,full?1:Math.min(.8,complete/40),full?null:'INSTITUTIONAL_HISTORY_PARTIAL');
  }
  if(kind==='valuation'){
   let available=0;for(const name of ['pe','pb','yield']){const metric=value[name];if(metric?.value===null||metric?.value===undefined)continue;const n=numberOrNull(metric.value);if(n===null||n<0||name!=='yield'&&n===0||name==='yield'&&n>100||!dateOK(metric.dataDate)||!metric.source)throw Error('VALUATION_VALUE_OR_DATE_INVALID');available++;}
   if(!available)throw Error('VALUATION_EMPTY');return result(true,available===3,available/3,available===3?null:'VALUATION_PARTIAL');
  }
  if(kind==='revenue'){
   const rows=Array.isArray(value)?value:value.rows;if(!rows?.length)throw Error('REVENUE_HISTORY_EMPTY');const seen=new Set(),bySymbol=new Map<string,any[]>();
   const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}).slice(0,7);
   for(const r of rows){const month=r.yearMonth||r.month,symbol=r.symbol||context.symbol||'',key=symbol+':'+month;if(context.symbol&&symbol!==context.symbol)throw Error('REVENUE_SYMBOL_MISMATCH');if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month>=today||seen.has(key)||!Number.isFinite(r.revenue)||r.revenue<0||r.estimated===true)throw Error('REVENUE_MONTH_OR_VALUE_INVALID');seen.add(key);const list=bySymbol.get(symbol)||[];list.push(r);bySymbol.set(symbol,list);}
   for(const list of bySymbol.values()){const map=new Map(list.map(r=>[r.yearMonth||r.month,r]));for(const r of list){const [y,m]=String(r.yearMonth||r.month).split('-').map(Number),prev=new Date(Date.UTC(y,m-2,1)).toISOString().slice(0,7),lastYear=`${y-1}-${String(m).padStart(2,'0')}`;for(const [field,key]of[['mom',prev],['yoy',lastYear]]){const p=map.get(key);if(p&&p.revenue>0&&r[field]!==null&&r[field]!==undefined&&Math.abs(r[field]-(r.revenue/p.revenue-1)*100)>1e-6)throw Error('REVENUE_COMPARISON_MISMATCH');}}}
   const months=rows.map((r:any)=>r.yearMonth||r.month).sort(),contiguous=months.slice(1).every((m:string,i:number)=>{const [y,n]=months[i].split('-').map(Number);return m===new Date(Date.UTC(y,n,1)).toISOString().slice(0,7)});const full=bySymbol.size===1&&rows.length>=24&&contiguous;return result(true,full,full?1:Math.min(.8,rows.length/24),full?null:'REVENUE_HISTORY_PARTIAL');
  }
  const news=value.news||[];for(const r of news){if(!r.title||!r.source||!/^https?:\/\//.test(r.url)||!Number.isFinite(Date.parse(r.publishedAt))||Date.parse(r.publishedAt)>Date.now()+60000||context.symbol&&r.stockSymbol&&r.stockSymbol!==context.symbol)throw Error('NEWS_INVALID');}
  const checked=value.sources?.some((s:any)=>s.status==='ready')||news.length>0;return result(checked,checked&&!value.stale&&!value.refreshFailed,checked&&!value.stale&&!value.refreshFailed?1:checked?.5:0,checked?null:'NEWS_NOT_CHECKED');
 }catch(e){return result(false,false,0,e instanceof Error?e.message:'VALIDATION_FAILED');}
}
export function assertDataset(kind:DatasetKind,value:any,context:Parameters<typeof validateDataset>[2]={}){const validation=validateDataset(kind,value,context);if(!validation.valid)throw Error(validation.reason||'VALIDATION_FAILED');return validation;}
export function guardedSnapshot(key:string){return /^(etf:(universe|holdings):|live-quote:\d{4,6}$|stock:\d{4,6}$|market-heatmap:|market-flow:|official-price-day:|v2:detail:|institutional-history:(official-v1|market:|stock:|calendar:)|institutional-anomaly:.*:stock:|revenue:mops:)/.test(key)}
export function assertPublication(key:string,data:any,dataDate:string|null,previous:any){
 if(!guardedSnapshot(key))return;
 if(key.startsWith('etf:universe:')){validateUniverse(data);if(key!==`etf:universe:${data.market}`||dataDate!==new Date(data.fetchedAt).toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}))throw Error('ETF_UNIVERSE_IDENTITY_DATE_INVALID');if(previous?.dataDate&&dataDate!<previous.dataDate)throw Error('ETF_UNIVERSE_DATE_REGRESSION');return;}
 if(key.startsWith('etf:holdings:')){validatePair(data,previous?.data);if(key!==`etf:holdings:${data.etfCode}`||dataDate!==data.current.dataDate)throw Error('ETF_HOLDINGS_IDENTITY_DATE_INVALID');return;}
 if(key.startsWith('live-quote:')){if(data.id!==key.slice(11))throw Error('LIVE_SYMBOL_MISMATCH');const q=validateLiveQuote(data,previous?.data);if(dataDate!==q.tradeDate||data.change!==q.change||data.changePct!==q.changePct)throw Error('LIVE_CHANGE_NOT_VALIDATED');return;}
 if(previous?.dataDate&&dataDate&&dataDate<previous.dataDate)throw Error('STALE_DATASET_SNAPSHOT_REJECTED');
 if(key.startsWith('v2:detail:')){for(const name of ['rawPrice','adjustedPrice','institutional','valuation','revenue'] as DatasetKind[]){const d=data.datasets?.[name],old=previous?.data?.datasets?.[name];if(d?.value!==null&&d?.value!==undefined){assertDataset(name,d.value,{symbol:key.split(':').at(-1),market:data.market||data.datasets?.rawPrice?.value?.at?.(-1)?.market,raw:data.datasets?.rawPrice?.value});if(old?.value){if(old.dataDate&&d.dataDate&&d.dataDate<old.dataDate)throw Error('TRUSTED_DATASET_DATE_DOWNGRADE');if(name==='valuation')for(const metric of ['pe','pb','yield']){const a=old.value[metric],b=d.value[metric];if(a?.value!=null&&b?.value!=null&&(b.dataDate<a.dataDate||b.dataDate===a.dataDate&&sourcePriority(b.source)<sourcePriority(a.source)))throw Error('TRUSTED_VALUATION_DOWNGRADE');}if(name==='revenue'||name==='institutional'){const rows=name==='revenue'?d.value.rows:d.value.days,prior=name==='revenue'?old.value.rows:old.value.days;if(rows&&prior&&rows.length<Math.min(prior.length,name==='revenue'?24:40))throw Error('TRUSTED_HISTORY_DOWNGRADE');}}}}return;}
 if(key.startsWith('market-flow:')){const rows=(data.rows||[]).filter((r:any)=>[r.foreign,r.trust,r.dealer].some(Number.isFinite)).map((r:any)=>({...r,date:r.market==='上櫃'?data.tpexDate||data.institutionalDate:data.institutionalDate}));if(rows.length)assertDataset('institutional',rows);return;}
 if(key.startsWith('revenue:mops:')){assertDataset('revenue',data);return;}
 if(key.startsWith('institutional-')){
  if(data.status==='NO_DATA'){if(previous?.data?.status==='READY')throw Error('TRUSTED_INSTITUTIONAL_DOWNGRADE');return;}
  if(key.includes(':calendar:')){if(!data.dates?.length||data.dates.some((d:string)=>!dateOK(d)))throw Error('INSTITUTIONAL_CALENDAR_INVALID');return;}
  assertDataset('institutional',data);return;
 }
}
