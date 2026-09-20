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
 const days=[...(snapshot?.canonicalDays||[])];
 const latest=official?.data?.rows?.find((r:any)=>String(r.id)===symbol);
 if(latest&&(!days.length||latest.date>=days.at(-1).date)){
  const day={date:latest.date,foreign:latest.foreign??null,trust:latest.trust??null,dealer:latest.dealer??null,total:latest.total??null,volume:null,turnoverValue:null};
  const index=days.findIndex(d=>d.date===day.date);if(index>=0)days[index]={...days[index],...day};else days.push(day);
 }
 return {symbol,days,historyCurrent:!!snapshot&&(!latest||snapshot.tradeDate>=latest.date),tradeDate:days.at(-1)?.date??null,source:latest?.source||snapshot?.records?.[0]?.source||'未取得',anomaly:snapshot?.tradeDate===days.at(-1)?.date?snapshot.anomaly:null,records:snapshot?.tradeDate===days.at(-1)?.date?snapshot.records:[]};
}
export async function attachReadyInstitutional(data:any){
 const ready=await readInstitutionalStock(String(data.id));
 const flowAnalysis=analyzeFlow(data.bars||[],data.chips||[],ready.source, new Date(),ready.days);
 if(!ready.historyCurrent){flowAnalysis.rolling=null;flowAnalysis.rollingInvestors=flowAnalysis.rollingInvestors.map(g=>({...g,net:null}));flowAnalysis.historyDates=[];}
 return {...data,flowAnalysis,institutionalDataDate:flowAnalysis.displayDate,institutionalAnomaly:ready.anomaly,institutionalAnomalies:ready.records};
}
