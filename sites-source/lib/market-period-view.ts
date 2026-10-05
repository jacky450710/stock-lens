import {readClassifiedFlow} from './classified-flow-cache';
import {readSnapshot} from './server-snapshot';
import {marketDayCoverage} from './latest-trading-day';
import {classificationFor} from './classification-snapshot';
import {buildSectorSnapshots,type SnapshotInvestor} from './sector-snapshot';
import {aggregateFundPeriod,periodAvailability,periodAxisScales,type HistoryDates} from './fund-flow-period';
import {bubbleAxisScale,bubbleCoordinates} from './bubble-layout';
const periods=[1,5,10,20];
const pending=new Map<string,Promise<any>>(),cache=new Map<string,any>();
function stockPoints(days:any[],dates:HistoryDates,date:string,period:number,kind:SnapshotInvestor){
 const aggregate=(n:number)=>{
  const result=new Map<string,any>();
  for(const market of periodAvailability(dates,date,n).markets){
   const valid=dates[market].filter(d=>d<=date),selected=valid.slice(-n),previous=valid.slice(-(n+Math.min(n,10)),-n);
   for(const day of days)for(const r of day.rows.filter((r:any)=>r.market===(market==='twse'?'上市':'上櫃'))){
    if(!selected.includes(day.date)&&!previous.includes(day.date))continue;
    const s=result.get(r.id)||{id:r.id,name:r.name,market:r.market,amount:0,turnover:0,previousAmount:0,previousTurnover:0,netShares:0,currentSamples:0,previousSamples:0,comparisonReady:previous.length===Math.min(n,10)};
    if(selected.includes(day.date)){s.amount+=r[kind]*r.close;s.turnover+=r.turnover;s.netShares+=r[kind];s.currentSamples++}else{s.previousAmount+=r[kind]*r.close;s.previousTurnover+=r.turnover;s.previousSamples++}
    result.set(r.id,s);
   }
  }
  return [...result.values()].filter(s=>s.turnover>0).map(s=>{const complete=s.currentSamples===n,strength=s.amount/s.turnover*100,previousStrength=complete&&s.comparisonReady&&s.previousSamples===Math.min(n,10)&&s.previousTurnover>0?s.previousAmount/s.previousTurnover*100:null;return {...s,complete,strength,acceleration:previousStrength===null?null:strength-previousStrength}});
 };
 const all=periods.flatMap(aggregate),xs=bubbleAxisScale(all.map(s=>s.strength)),ys=bubbleAxisScale(all.map(s=>s.acceleration??0));
 return aggregate(period).map(s=>({...s,...bubbleCoordinates(s.strength,s.acceleration??0,xs,ys,s.acceleration!==null,false)}));
}
async function loadDataset(summary:any,tw:any,tp:any){
 const latest=summary.date,currentRows=new Map((summary.rows||[]).map((r:any)=>[r.id,r]));
 const requested:HistoryDates={twse:summary.marketCoverage?.twse?(tw?.dates||[]):[],tpex:summary.marketCoverage?.tpex?(tp?.dates||[]):[]};
 const dates=[...new Set([...requested.twse,...requested.tpex])].filter(d=>d<=latest).sort();
 const stored=await Promise.all(dates.map(date=>readSnapshot<any>('market-session:official-v1:'+date)));
 const ledger=new Map(stored.filter(s=>s?.data?.dateValidation==='official-complete-v1').map(s=>[s!.data.date,s!.data]));
 const ready:HistoryDates={twse:[],tpex:[]};
 for(const market of ['twse','tpex'] as const){
  for(const d of [...requested[market]].filter(d=>d<=latest).sort().reverse()){
   const day=ledger.get(d);if(!day||!marketDayCoverage(day,d)[market])break;ready[market].unshift(d);
  }
 }
 const days=dates.flatMap(date=>{
  const day=ledger.get(date);if(!day)return [];
  const prices=new Map([...day.twDaily.rows,...day.tpexDaily].map((r:any)=>[r.symbol,r]));
  const rows=['twse','tpex'].flatMap(m=>{
   if(!ready[m as keyof HistoryDates].includes(date))return [];
   return (m==='twse'?day.twInstitutional:day.tpexInstitutional).flatMap((r:any)=>{
    const p:any=prices.get(r.id);if(!p||!/^\d{4}$/.test(r.id)||!p.close)return [];
    const c:any=currentRows.get(r.id)||classificationFor(r.id);
    return [{...c,id:r.id,name:r.name,market:m==='twse'?'上市':'上櫃',industry:c.industry||c.primarySector||'其他',majorIndustry:c.majorIndustry||c.primarySector,segment:c.segment||c.subSector,fundTheme:c.fundTheme||c.theme,
     foreign:r.total-r.trust-r.dealer,trust:r.trust,dealer:r.dealer,total:r.total,close:p.close,turnover:p.turnoverValue,volume:p.volume}];
   });
  });return [{date,rows}];
 });
 return {days,frames:buildSectorSnapshots(days),dates:ready};
}
export async function readMarketPeriod(period:number,kind:SnapshotInvestor='total',requestedDate?:string){
 const [summary,tw,tp]=await Promise.all([readClassifiedFlow('summary'),readSnapshot<any>('institutional-history:calendar:TWSE'),readSnapshot<any>('institutional-history:calendar:TPEx')]);
 if(!summary?.data?.rows?.length)return null;
 const key=JSON.stringify([summary.data.date,summary.data.officialRevision,tw?.data?.generation,tp?.data?.generation]);
 let dataset=cache.get(key);
 if(!dataset){let task=pending.get(key);if(!task){task=loadDataset(summary.data,tw?.data,tp?.data).finally(()=>pending.delete(key));pending.set(key,task)}dataset=await task;cache.set(key,dataset);while(cache.size>2)cache.delete(cache.keys().next().value!)}
 const date=requestedDate||summary.data.date;if(date>summary.data.date)return {status:'HISTORY_PENDING',period,date,points:[],sectors:[],availability:periodAvailability(dataset.dates,date,period)};
 const availability=periodAvailability(dataset.dates,date,period),axisScales=periodAxisScales(dataset.frames,date,kind,dataset.dates);
 const sectors=aggregateFundPeriod(dataset.frames,date,period,kind,dataset.dates).map(s=>({...s,...bubbleCoordinates(s.strength,s.acceleration??0,axisScales.x,axisScales.y,s.acceleration!==null,false)}));
 const windows=Object.fromEntries(availability.markets.map(m=>{const d=dataset.dates[m].filter((d:string)=>d<=date);return [m,{current:d.slice(-period),previous:d.slice(-(period+Math.min(period,10)),-period)}]}));
 return {status:availability.enabled?'READY':'HISTORY_PENDING',period,investor:kind,date,officialRevision:summary.data.officialRevision,availability,windows,axisScales,
  points:stockPoints(dataset.days,dataset.dates,date,period,kind),sectors,historyTradingDates:dataset.dates,source:'D1 validated official daily sessions'};
}
