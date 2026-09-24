import {marketUniverse} from './institutional-market-history';
const symbolMarkets=new Map([...marketUniverse('TPEx').map(s=>[s.id,'TPEx'] as const),...marketUniverse('TWSE').map(s=>[s.id,'TWSE'] as const)]);
import {ANOMALY_VERSION} from './institutional-anomaly';
import {readSnapshot} from './server-snapshot';
import {analyzeFlow} from './flow-analysis';
import {latestInstitutionalDay} from './institutional-latest';
import {taipeiTradingCandidates} from './latest-trading-day';

// Read-only consumer of Phase 5's canonical history. Never fetch or score here.
const memo=new Map<string,{at:number,value:any}>();
const pending=new Map<string,Promise<any>>();
async function cached(key:string){
 const hit=memo.get(key);if(hit&&Date.now()-hit.at<30_000)return hit.value;
 if(pending.has(key))return pending.get(key);
 const task=readSnapshot<any>(key).then(value=>{if(memo.size>200)memo.clear();memo.set(key,{at:Date.now(),value});return value}).finally(()=>pending.delete(key));
 pending.set(key,task);return task;
}
export async function readInstitutionalStock(symbol:string,force=false){
 const market=symbolMarkets.get(symbol);
 const [saved,official]=await Promise.all([cached(`institutional-anomaly:${ANOMALY_VERSION}:stock:${symbol}`),market?latestInstitutionalDay(market,force):Promise.resolve(null)]);
 const snapshot=saved?.data;
 let days=[...(snapshot?.canonicalDays||[])];
 let institutionalTradingDates:string[]|undefined;
 if(market){const calendar=(await cached(`institutional-history:calendar:${market}`))?.data;if(calendar?.status==='READY'){const index=(await cached(`institutional-history:${market}:index:${calendar.generation}:${Number(symbol)%20}`))?.data;const stock=index?.[symbol];if(stock){days=stock.days;institutionalTradingDates=calendar.dates;}}}
 const latest=official?.rows.find(r=>r.id===symbol);
 if(latest){
  const day={date:latest.date,foreign:latest.foreign??null,trust:latest.trust??null,dealer:latest.dealer??null,total:latest.total??null,volume:null,turnoverValue:null};
  const index=days.findIndex(d=>d.date===day.date);if(index>=0)days[index]={...days[index],...day};else days.push(day);
  days=days.filter(d=>d.date<=day.date).sort((a,b)=>a.date.localeCompare(b.date));
 }
 // A failed live request must not present a weeks-old historical row as today's latest record.
 if(!latest&&(!official||days.at(-1)?.date<taipeiRecentFloor()))days=[];
 const tradeDate=days.at(-1)?.date??null;
 return {symbol,days,institutionalTradingDates,tradeDate,officialLatestInstitutionalDate:official?.date??null,parsedDate:latest?.date??null,canonicalDate:tradeDate,snapshotDate:official?.date??null,source:latest?.source||snapshot?.records?.[0]?.source||'未取得',anomaly:snapshot?.tradeDate===tradeDate?snapshot.anomaly:null,records:snapshot?.tradeDate===tradeDate?snapshot.records:[]};
}
function taipeiRecentFloor(){return taipeiTradingCandidates(4).at(-1)!}
export async function attachReadyInstitutional(data:any,force=false){
 const ready=await readInstitutionalStock(String(data.id),force);
 const flowAnalysis=analyzeFlow(data.bars||[],data.chips||[],ready.source, new Date(),ready.days,ready.institutionalTradingDates);
 return {...data,flowAnalysis,institutionalDataDate:flowAnalysis.displayDate,officialLatestInstitutionalDate:ready.officialLatestInstitutionalDate,institutionalParsedDate:ready.parsedDate,institutionalCanonicalDate:ready.canonicalDate,institutionalSnapshotDate:ready.snapshotDate,institutionalAnomaly:flowAnalysis.quoteDate===flowAnalysis.displayDate?ready.anomaly:null,institutionalAnomalies:flowAnalysis.quoteDate===flowAnalysis.displayDate?ready.records:[]};
}
