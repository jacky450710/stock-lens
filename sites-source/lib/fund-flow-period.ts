import type {SectorSnapshotFrame,SnapshotInvestor,SectorSnapshot} from './sector-snapshot';
import {bubbleAxisScale} from './bubble-layout';
type Market='twse'|'tpex';
export type HistoryDates={twse:string[];tpex:string[]};
export function periodAvailability(dates:HistoryDates,date:string,period:number){
 const counts={twse:dates.twse.filter(d=>d<=date).length,tpex:dates.tpex.filter(d=>d<=date).length};
 const markets=(['twse','tpex'] as Market[]).filter(m=>counts[m]>=period&&dates[m].includes(date));
 return {counts,markets,enabled:markets.length>0,comparisonDays:Math.min(period,10),momentumMarkets:markets.filter(m=>counts[m]>=period+Math.min(period,10))};
}
export function frameTradingDates(frames:SectorSnapshotFrame[]):HistoryDates {
 const dates=(market:Market)=>[...new Set(frames.filter(f=>f.byMarket?.[market]?.length || (!f.byMarket && market==='twse'&&f.sectors.length)).map(f=>f.date))].sort();
 return {twse:dates('twse'),tpex:dates('tpex')};
}
export function periodAxisScales(frames:SectorSnapshotFrame[],date:string,kind:SnapshotInvestor,dates:HistoryDates){
 const all=[1,5,10,20].flatMap(p=>aggregateFundPeriod(frames,date,p,kind,dates));
 return {x:bubbleAxisScale(all.map(s=>s.strength)),y:bubbleAxisScale(all.map(s=>s.acceleration??0))};
}
export function aggregateFundPeriod(frames:SectorSnapshotFrame[],date:string,period:number,kind:SnapshotInvestor,verifiedDates:HistoryDates,major='全部'){
 const availability=periodAvailability(verifiedDates,date,period);
 const current=new Map<string,any>(),prior=new Map<string,{amount:number;turnover:number}>();
 for(const market of availability.markets){
  const dates=verifiedDates[market].filter(d=>d<=date).sort(),selected=dates.slice(-period),previous=dates.slice(-(period+availability.comparisonDays),-period);
  const comparable=previous.length===availability.comparisonDays;
  const collect=(target:any,priorWindow:boolean)=>{
   for(const frame of frames.filter(f=>f.kind===kind&&(priorWindow?previous:selected).includes(f.date))){
    const sectors=frame.byMarket?.[market] || (!frame.byMarket&&market==='twse'?frame.sectors:[]);
    for(const sector of sectors){
     if(major!=='全部'&&sector.major!==major)continue;
     if(priorWindow){const old=target.get(sector.name)||{amount:0,turnover:0};old.amount+=sector.netAmount;old.turnover+=sector.turnover;target.set(sector.name,old);continue;}
     const old=target.get(sector.name)||{...sector,rows:[],netShares:0,netAmount:0,turnover:0,positive:0,count:0,flows:{foreign:0,trust:0,dealer:0,total:0},markets:[],comparable:true,observedDates:new Set<string>(),acceleration:null};
     old.netAmount+=sector.netAmount;old.turnover+=sector.turnover;old.positive+=sector.positive;old.count+=sector.count;
     for(const k of ['foreign','trust','dealer','total'] as SnapshotInvestor[])old.flows[k]+=sector.flows[k];
     if(!old.markets.includes(market))old.markets.push(market);old.comparable&&=comparable;old.observedDates.add(frame.date);target.set(sector.name,old);
    }
   }
  };
  collect(current,false);collect(prior,true);
 }
 return [...current.values()].map(sector=>{
  const strength=sector.turnover?sector.netAmount/sector.turnover*100:0,p=prior.get(sector.name);
  // No previous observed turnover means unknown momentum, never invented zero.
  const previousStrength=sector.comparable&&p&&p.turnover>0?p.amount/p.turnover*100:null;
  return {...sector,netShares:sector.flows[kind],strength,previousStrength,acceleration:previousStrength===null?null:strength-previousStrength,
   comparisonDays:availability.comparisonDays,breadth:sector.count?sector.positive/sector.count*100:0,activity:Math.log1p(sector.turnover),hotScore:0,x:50,y:50,size:44,quadrant:previousStrength===null?'歷史不足':'',observedDates:undefined};
 });
}
