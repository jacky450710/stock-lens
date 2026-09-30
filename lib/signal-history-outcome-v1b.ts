import type {SignalEventV1A} from './signal-history-ledger-v1a.ts';

export const SIGNAL_OUTCOME_VERSION='signal-history-outcome-v1b';
export type PriceDayV1B={dataDate:string;sourceKey:string;closes:Record<string,number>};
export type Horizon=5|10|20;
export type OutcomePoint={status:'PENDING'|'MATURED'|'TARGET_PRICE_MISSING';outcomeDate:string|null;outcomeClose:number|null;return:number|null;favorableReturn:number|null};
export type EventOutcome={signalDate:string;symbol:string;direction:'buy'|'sell';signalClose:number;
  outcome5D:OutcomePoint;outcome10D:OutcomePoint;outcome20D:OutcomePoint};
export type OutcomeLedgerV1B={version:typeof SIGNAL_OUTCOME_VERSION;signalDate:string;sourceLedgerKey:string;events:EventOutcome[];updatedAt:string};
const pending=():OutcomePoint=>({status:'PENDING',outcomeDate:null,outcomeClose:null,return:null,favorableReturn:null});
export const outcomeEventKey=(e:Pick<EventOutcome,'signalDate'|'symbol'|'direction'>)=>`${e.signalDate}:${e.symbol}:${e.direction}`;

/** Dates come only from verified canonical market snapshots, never a calendar. */
export function verifiedTradingDates(days:PriceDayV1B[],signalDate:string){
 return [...days].filter(d=>d.dataDate>signalDate).sort((a,b)=>a.dataDate.localeCompare(b.dataDate));
}
export function calculateEventOutcomes(events:SignalEventV1A[],days:PriceDayV1B[],previous?:OutcomeLedgerV1B):EventOutcome[]{
 if(!events.length)throw Error('EMPTY_SIGNAL_LEDGER');
 const signalDate=events[0].signalDate,seen=new Set<string>();
 if(events.some(e=>e.signalDate!==signalDate||e.priceDataDate!==signalDate||e.institutionalDataDate!==signalDate||
  !Number.isFinite(e.close)||e.close<=0||seen.has(outcomeEventKey(e))||!seen.add(outcomeEventKey(e))))throw Error('INVALID_SIGNAL_LEDGER');
 const ordered=verifiedTradingDates(days,signalDate);
 if(new Set(ordered.map(d=>d.dataDate)).size!==ordered.length||
  ordered.some(d=>Object.values(d.closes).some(v=>!Number.isFinite(v)||v<=0)))throw Error('INVALID_PRICE_DAYS');
 const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
 if(ordered.some(d=>d.dataDate>today))throw Error('FUTURE_PRICE_DAY');
 const saved=new Map(previous?.events.map(e=>[outcomeEventKey(e),e])??[]);
 if(previous&&(previous.signalDate!==signalDate||previous.events.length!==events.length||saved.size!==events.length))throw Error('OUTCOME_LEDGER_MISMATCH');
 return events.map(e=>{
  const old=saved.get(outcomeEventKey(e));
  if(old&&(old.signalClose!==e.close||old.direction!==e.direction))throw Error('OUTCOME_SOURCE_CHANGED');
  const point=(n:Horizon):OutcomePoint=>{
   const prior=old?.[`outcome${n}D`];if(prior?.status==='MATURED')return prior;
   if(ordered.length<n)return pending();
   const day=ordered[n-1],close=day.closes[e.symbol];
   if(!Number.isFinite(close)||close<=0)return {status:'TARGET_PRICE_MISSING',outcomeDate:day.dataDate,
    outcomeClose:null,return:null,favorableReturn:null};
   const value=(close/e.close-1)*100;
   return {status:'MATURED',outcomeDate:day.dataDate,outcomeClose:close,return:value,
    favorableReturn:e.direction==='buy'?value:-value};
  };
  return {signalDate,symbol:e.symbol,direction:e.direction,signalClose:e.close,
   outcome5D:point(5),outcome10D:point(10),outcome20D:point(20)};
 });
}
