import {assertIntradayPublication} from './intraday-candles';
import {validateLiveQuote} from './live-market';
import {validateUniverse,validatePair} from './etf-model';
import {latestCompletedDate,validDate,sourcePriority} from './data-integrity';
import {assertDataset} from './dataset-validation';
import {assertOverviewConsistency} from './stock-consistency';
export {validateDataset,assertDataset,PUBLICATION_VERSION} from './dataset-validation';
export type {DatasetKind,Validation} from './dataset-validation';
import type {DatasetKind} from './dataset-validation';
const dateOK=(d:unknown)=>typeof d==='string'&&validDate(d)&&d<=latestCompletedDate();
export function guardedSnapshot(key:string){return /^(intraday60:\d{4,6}$|etf:(universe|holdings):|live-quote:\d{4,6}$|stock:\d{4,6}$|market-heatmap:|market-flow:|official-price-day:|v2:detail:|institutional-history:(official-v1|market:|stock:|calendar:)|institutional-anomaly:.*:stock:|revenue:mops:)/.test(key)}
export function assertPublication(key:string,data:any,dataDate:string|null,previous:any){
 if(!guardedSnapshot(key))return;
 if(key.startsWith('intraday60:')){if(data.symbol!==key.slice(11)||dataDate!==data.dataDate)throw Error('INTRADAY_IDENTITY_DATE_INVALID');assertIntradayPublication(data,previous);return;}
 if(key.startsWith('etf:universe:')){validateUniverse(data);if(key!==`etf:universe:${data.market}`||dataDate!==new Date(data.fetchedAt).toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}))throw Error('ETF_UNIVERSE_IDENTITY_DATE_INVALID');if(previous?.dataDate&&dataDate!<previous.dataDate)throw Error('ETF_UNIVERSE_DATE_REGRESSION');return;}
 if(key.startsWith('etf:holdings:')){validatePair(data,previous?.data);if(key!==`etf:holdings:${data.etfCode}`||dataDate!==data.current.dataDate)throw Error('ETF_HOLDINGS_IDENTITY_DATE_INVALID');return;}
 if(key.startsWith('live-quote:')){if(data.id!==key.slice(11))throw Error('LIVE_SYMBOL_MISMATCH');const q=validateLiveQuote(data,previous?.data);if(dataDate!==q.tradeDate||data.change!==q.change||data.changePct!==q.changePct)throw Error('LIVE_CHANGE_NOT_VALIDATED');return;}
 if(previous?.dataDate&&dataDate&&dataDate<previous.dataDate)throw Error('STALE_DATASET_SNAPSHOT_REJECTED');
 if(/^stock:\d{4,6}$/.test(key)){assertOverviewConsistency({...data,id:key.slice(6)});return;}
 if(key.startsWith('v2:detail:')){for(const name of ['rawPrice','adjustedPrice','institutional','valuation','revenue'] as DatasetKind[]){const d=data.datasets?.[name],old=previous?.data?.datasets?.[name];if(d?.value!==null&&d?.value!==undefined){assertDataset(name,d.value,{symbol:key.split(':').at(-1),market:data.market||data.datasets?.rawPrice?.value?.at?.(-1)?.market,raw:data.datasets?.rawPrice?.value});if(old?.value){if(old.dataDate&&d.dataDate&&d.dataDate<old.dataDate)throw Error('TRUSTED_DATASET_DATE_DOWNGRADE');if(name==='valuation')for(const metric of ['pe','pb','yield']){const a=old.value[metric],b=d.value[metric];if(a?.value!=null&&b?.value!=null&&(b.dataDate<a.dataDate||b.dataDate===a.dataDate&&sourcePriority(b.source)<sourcePriority(a.source)))throw Error('TRUSTED_VALUATION_DOWNGRADE');}if(name==='revenue'||name==='institutional'){const rows=name==='revenue'?d.value.rows:d.value.days,prior=name==='revenue'?old.value.rows:old.value.days;if(rows&&prior&&rows.length<Math.min(prior.length,name==='revenue'?24:40))throw Error('TRUSTED_HISTORY_DOWNGRADE');}}}}assertOverviewConsistency({...data,id:key.split(':').at(-1)});return;}
 if(key.startsWith('market-heatmap:')||key.startsWith('official-price-day:')){for(const row of data.stocks||data.rows||[])if(row.close!=null)assertOverviewConsistency({...row,id:String(row.symbol||row.id),bars:[row]},false);return;}
 if(key.startsWith('market-flow:')){const rows=(data.rows||[]).filter((r:any)=>[r.foreign,r.trust,r.dealer].some(Number.isFinite)).map((r:any)=>({...r,date:r.institutionalDate||(r.market==='上櫃'?data.tpexDate||data.institutionalDate:data.twseInstitutionalDate||data.institutionalDate)}));if(rows.length)assertDataset('institutional',rows);return;}
 if(key.startsWith('revenue:mops:')){assertDataset('revenue',data);return;}
 if(key.startsWith('institutional-')){
  if(data.status==='NO_DATA'){if(previous?.data?.status==='READY')throw Error('TRUSTED_INSTITUTIONAL_DOWNGRADE');return;}
  if(key.includes(':calendar:')){if(!data.dates?.length||data.dates.some((d:string)=>!dateOK(d)))throw Error('INSTITUTIONAL_CALENDAR_INVALID');return;}
  assertDataset('institutional',data);return;
 }
}
