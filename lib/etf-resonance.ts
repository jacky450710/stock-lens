import {holdingChanges,validatePair,type EtfPairEntry} from './etf-model';
// Minimum breadth is a product rule. L3 additionally requires 1,000 Taiwan lots;
// it indicates disclosure breadth/size, never an executed-trade estimate.
export const ETF_RESONANCE_CONFIG=Object.freeze({l2PerKind:2,l3PerKind:3,l3MinimumShares:1_000_000});
export function aggregateEtfPairs(input:EtfPairEntry[],requestedPeriod?:string){
 const seen=new Set<string>();const valid=input.filter(x=>{try{validatePair(x.pair);if(!x.pair.previous||x.fund.etfCode!==x.pair.etfCode||seen.has(x.fund.etfCode))return false;seen.add(x.fund.etfCode);return true}catch{return false}});
 const periods=[...new Set(valid.map(x=>x.pair.previous!.dataDate+' → '+x.pair.current.dataDate))].sort((a,b)=>b.slice(-10).localeCompare(a.slice(-10))||b.localeCompare(a));
 const period=requestedPeriod&&periods.includes(requestedPeriod)?requestedPeriod:periods[0]||null;
 const pairs=valid.filter(x=>x.pair.previous!.dataDate+' → '+x.pair.current.dataDate===period);
 const records=new Map<string,any>();let excludedActions=0;
 for(const {fund,pair,actions,stale} of pairs){for(const row of holdingChanges(pair,actions)){
  if(!row.comparable){excludedActions++;continue}if(row.direction==='unchanged')continue;
  const key=row.id+':'+row.direction;const r=records.get(key)||{id:row.id,name:row.name,direction:row.direction,funds:[]};
  r.funds.push({...row,etfCode:fund.etfCode,etfName:fund.etfName,kind:fund.kind,stale:!!stale,currentDate:pair.current.dataDate,previousDate:pair.previous!.dataDate});records.set(key,r);
 }}
 const sum=(funds:any[])=>({count:funds.length,sharesDelta:funds.reduce((n,f)=>n+f.sharesDelta,0),weightDelta:funds.reduce((n,f)=>n+f.weightDelta,0)});
 const rows=[...records.values()].map(r=>{const active=sum(r.funds.filter((f:any)=>f.kind==='active')),passive=sum(r.funds.filter((f:any)=>f.kind==='passive')),total=sum(r.funds);const level=active.count&&passive.count?(active.count>=ETF_RESONANCE_CONFIG.l3PerKind&&passive.count>=ETF_RESONANCE_CONFIG.l3PerKind&&Math.abs(total.sharesDelta)>=ETF_RESONANCE_CONFIG.l3MinimumShares?'L3':active.count>=ETF_RESONANCE_CONFIG.l2PerKind&&passive.count>=ETF_RESONANCE_CONFIG.l2PerKind?'L2':'L1'):null;return {...r,...total,active,passive,level}});
 const sort=(a:any,b:any)=>b.count-a.count||Math.abs(b.sharesDelta)-Math.abs(a.sharesDelta)||Math.abs(b.weightDelta)-Math.abs(a.weightDelta)||a.id.localeCompare(b.id);
 const common=(kind:string,direction:string)=>rows.filter(r=>r.direction===direction).map(r=>{const funds=r.funds.filter((f:any)=>f.kind===kind);return {...r,funds,...sum(funds)}}).filter(r=>r.count>=2).sort(sort);
 return {period,periods,included:pairs.length,activeIncluded:pairs.filter(x=>x.fund.kind==='active').length,passiveIncluded:pairs.filter(x=>x.fund.kind==='passive').length,excludedDifferentPeriod:valid.length-pairs.length,excludedActions,
  active:{buy:common('active','buy'),sell:common('active','sell')},passive:{buy:common('passive','buy'),sell:common('passive','sell')},
  resonance:{buy:rows.filter(r=>r.direction==='buy'&&r.level).sort(sort),sell:rows.filter(r=>r.direction==='sell'&&r.level).sort(sort)}};
}
