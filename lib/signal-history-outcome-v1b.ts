import type {SignalEventV1A} from './signal-history-ledger-v1a.ts';

export const SIGNAL_OUTCOME_VERSION='signal-history-outcome-v1b';
export type PriceDayV1B={dataDate:string;sourceKey:string;closes:Record<string,number>};
export type Horizon=5|10|20;
export type OutcomePoint={status:'PENDING'|'MATURED';outcomeDate:string|null;outcomeClose:number|null;return:number|null;favorableReturn:number|null};
export type EventOutcome={signalDate:string;symbol:string;direction:'buy'|'sell';signalClose:number;
  outcome5D:OutcomePoint;outcome10D:OutcomePoint;outcome20D:OutcomePoint};
export type OutcomeLedgerV1B={version:typeof SIGNAL_OUTCOME_VERSION;signalDate:string;sourceLedgerKey:string;events:EventOutcome[];updatedAt:string};
const pending=():OutcomePoint=>({status:'PENDING',outcomeDate:null,outcomeClose:null,return:null,favorableReturn:null});
export const outcomeEventKey=(e:Pick<EventOutcome,'signalDate'|'symbol'|'direction'>)=>`${e.signalDate}:${e.symbol}:${e.direction}`;

// Missing snapshots on a weekday may be a holiday or a failed capture. Without
// an official session calendar we cannot prove the Nth session; remain pending.
export function hasUnverifiedGap(from:string,to:string){
 const day=new Date(`${from}T00:00:00Z`),end=new Date(`${to}T00:00:00Z`);
 if(!Number.isFinite(day.getTime())||!Number.isFinite(end.getTime())||day>=end)return true;
 for(day.setUTCDate(day.getUTCDate()+1);day<end;day.setUTCDate(day.getUTCDate()+1))
  if(day.getUTCDay()!==0&&day.getUTCDay()!==6)return true;
 return false;
}
export function calculateEventOutcomes(events:SignalEventV1A[],days:PriceDayV1B[],previous?:OutcomeLedgerV1B):EventOutcome[]{
 if(!events.length)throw Error('EMPTY_SIGNAL_LEDGER');
 const signalDate=events[0].signalDate,seen=new Set<string>();
 if(events.some(e=>e.signalDate!==signalDate||e.priceDataDate!==signalDate||e.institutionalDataDate!==signalDate||
  !Number.isFinite(e.close)||e.close<=0||seen.has(outcomeEventKey(e))||!seen.add(outcomeEventKey(e))))throw Error('INVALID_SIGNAL_LEDGER');
 const ordered=[...days].filter(d=>d.dataDate>signalDate).sort((a,b)=>a.dataDate.localeCompare(b.dataDate));
 if(new Set(ordered.map(d=>d.dataDate)).size!==ordered.length||
  ordered.some(d=>Object.values(d.closes).some(v=>!Number.isFinite(v)||v<=0)))throw Error('INVALID_PRICE_DAYS');
 const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
 if(ordered.some(d=>d.dataDate>today))throw Error('FUTURE_PRICE_DAY');
 let covered=0,priorDate=signalDate;
 for(const d of ordered){if(hasUnverifiedGap(priorDate,d.dataDate))break;covered++;priorDate=d.dataDate}
 const saved=new Map(previous?.events.map(e=>[outcomeEventKey(e),e])??[]);
 if(previous&&(previous.signalDate!==signalDate||previous.events.length!==events.length||saved.size!==events.length))throw Error('OUTCOME_LEDGER_MISMATCH');
 return events.map(e=>{
  const old=saved.get(outcomeEventKey(e));
  if(old&&(old.signalClose!==e.close||old.direction!==e.direction))throw Error('OUTCOME_SOURCE_CHANGED');
  const point=(n:Horizon):OutcomePoint=>{
   const prior=old?.[`outcome${n}D`];if(prior?.status==='MATURED')return prior;
   if(covered<n)return prior??pending();
   const day=ordered[n-1],close=day.closes[e.symbol];
   if(!Number.isFinite(close)||close<=0)return prior??pending();
   const value=(close/e.close-1)*100;
   return {status:'MATURED',outcomeDate:day.dataDate,outcomeClose:close,return:value,
    favorableReturn:e.direction==='buy'?value:-value};
  };
  return {signalDate,symbol:e.symbol,direction:e.direction,signalClose:e.close,
   outcome5D:point(5),outcome10D:point(10),outcome20D:point(20)};
 });
}
