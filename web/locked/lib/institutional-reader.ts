// @ts-expect-error Hosting supplies Workers runtime bindings.
import {env as institutionalEnv} from 'cloudflare:workers';
import {readRemoteInstitutional} from './remote-institutional-reader';
import {readInstitutionalHistory,mergeInstitutionalDays} from './institutional-history-store';
import {marketUniverse} from './institutional-market-history';
const symbolMarkets=new Map([...marketUniverse('TPEx').map(s=>[s.id,'TPEx'] as const),...marketUniverse('TWSE').map(s=>[s.id,'TWSE'] as const)]);
import {ANOMALY_VERSION} from './institutional-anomaly';
import {readSnapshot} from './server-snapshot';
import {analyzeFlow} from './flow-analysis';

// Read-only consumer of Phase 5's canonical history. Never fetch or score here.
const memo=new Map<string,{at:number,value:any}>();
const pending=new Map<string,Promise<any>>();
async function cached(key:string){
 const hit=memo.get(key);if(hit&&Date.now()-hit.at<30_000)return hit.value;
 if(pending.has(key))return pending.get(key);
 const task=readSnapshot<any>(key).then(value=>{if(memo.size>200)memo.clear();memo.set(key,{at:Date.now(),value});return value}).finally(()=>pending.delete(key));
 pending.set(key,task);return task;
}
export async function readInstitutionalStock(symbol:string){
 const [saved,official]=await Promise.all([cached(`institutional-anomaly:${ANOMALY_VERSION}:stock:${symbol}`),cached('institutional-history:official-v1')]);
 const snapshot=saved?.data;
 const market=symbolMarkets.get(symbol);
 const persisted=await readInstitutionalHistory(symbol,market||'TWSE');
 let days=mergeInstitutionalDays(snapshot?.canonicalDays||[],persisted.days);
 let institutionalTradingDates=persisted.dates,calendarVerified=persisted.calendarVerified;
 if(market){const calendar=(await cached(`institutional-history:calendar:${market}`))?.data;if(calendar?.status==='READY'){const index=(await cached(`institutional-history:${market}:index:${calendar.generation}:${Number(symbol)%20}`))?.data;const stock=index?.[symbol];if(stock){calendarVerified=calendarVerified||calendar.calendarVerified===true;days=mergeInstitutionalDays(stock.days,days);if(calendar.calendarVerified===true)institutionalTradingDates=[...new Set([...calendar.dates,...institutionalTradingDates])].sort();}}}
 const latest=official?.data?.rows?.find((r:any)=>String(r.id)===symbol);
 if(latest?.market&&((['上櫃','TPEx'].includes(latest.market)?'TPEx':'TWSE')!==market))throw Error('INSTITUTIONAL_MARKET_CONFLICT');
 if(latest&&(!days.length||latest.date>=days.at(-1).date)){
  const day={date:latest.date,foreign:latest.foreign??null,trust:latest.trust??null,dealer:latest.dealer??null,total:latest.total??null,volume:null,turnoverValue:null};
  days=mergeInstitutionalDays(days,[day]);if(!calendarVerified)institutionalTradingDates=[...new Set([...institutionalTradingDates,day.date])].sort();
 }
 let remoteSource:string|null=null,remoteError:string|null=null;
 if((institutionalEnv as any).MARKET_REMOTE_READS_ENABLED==='1'&&(institutionalEnv as any).MARKET_REMOTE_LATEST_ENABLED==='1')try{
  const publication=await readRemoteInstitutional((institutionalEnv as any).MARKET_REMOTE_READER_KEY,market==='TPEx'?'TPEx:institutional':'TWSE:institutional');
  const row=publication.rows.find(r=>r.id===symbol);
  if(row&&(!days.length||row.date>days.at(-1).date)){days=mergeInstitutionalDays(days,[{...row,volume:null,turnoverValue:null}]);remoteSource=row.source;}
 }catch(e){remoteError=e instanceof Error&&/^REMOTE_[A-Z_]+$/.test(e.message)?e.message:'REMOTE_INSTITUTIONAL_UNAVAILABLE';}
 if(!calendarVerified)institutionalTradingDates=[...new Set([...institutionalTradingDates,...days.map(d=>d.date)])].sort();
 return {symbol,days,remoteError,historyDays:days.filter(d=>[d.foreign,d.trust,d.dealer,d.total].every(Number.isFinite)).length,institutionalTradingDates,calendarVerified,tradeDate:days.at(-1)?.date??null,source:remoteSource||persisted.source||latest?.source||snapshot?.records?.[0]?.source||'未取得',anomaly:snapshot&&snapshot.tradeDate===days.at(-1)?.date?snapshot.anomaly:null,records:snapshot&&snapshot.tradeDate===days.at(-1)?.date?snapshot.records:[]};
}
export async function attachReadyInstitutional(data:any){
 const ready=await readInstitutionalStock(String(data.id));
 const calendar=ready.institutionalTradingDates; // Price dates do not certify institutional publication days.
 const flowAnalysis=analyzeFlow(data.bars||[],data.chips||[],ready.source, new Date(),ready.days,ready.calendarVerified?calendar:undefined);
 return {...data,flowAnalysis,institutionalHistoryDays:ready.historyDays,institutionalHistory:ready.days,institutionalCalendar:calendar,institutionalCalendarVerified:ready.calendarVerified,institutionalSource:ready.source,institutionalDataDate:flowAnalysis.displayDate,institutionalAnomaly:ready.anomaly,institutionalAnomalies:ready.records};
}
