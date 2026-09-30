import {CLASSIFICATION_VERSION} from './market-themes.ts';
import {MARKET_RECORD_VERSION,type CanonicalMarketRecord} from './canonical-market.ts';
import {readSnapshot,readSnapshotDate,snapshotKeys,writeSnapshot} from './server-snapshot.ts';
import {SIGNAL_HISTORY_V1A_PREFIX,signalHistoryKey,type SignalLedgerV1A} from './signal-history-ledger-v1a.ts';
import {SIGNAL_OUTCOME_VERSION,calculateEventOutcomes,
  type OutcomeLedgerV1B,type PriceDayV1B} from './signal-history-outcome-v1b.ts';

const priceKey=`market-heatmap:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2`;
const dayPrefix='signal-history:canonical-price-day:v1b:';
const outcomePrefix='signal-history:outcomes:v1b:';
export const outcomeKey=(date:string)=>outcomePrefix+date;

/** Persist only an already validated canonical day's closes, never fetch prices. */
export async function captureOutcomePriceDay(data:{dataDate:string;stocks:CanonicalMarketRecord[]}){
 const date=data.dataDate,active=await readSnapshotDate(priceKey);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||active!==date||!data.stocks?.length)throw Error('OUTCOME_PRICE_DATE_GUARD');
 const rows=data.stocks.filter(r=>r.tradeDate===date&&r.status==='valid'&&
  typeof r.close==='number'&&r.close>0);
 if(rows.length<100||new Set(rows.map(r=>r.symbol)).size!==rows.length)throw Error('OUTCOME_PRICE_INCOMPLETE');
 const closes=Object.fromEntries(rows.map(r=>[r.symbol,r.close!])) as Record<string,number>;
 const key=dayPrefix+date,existing=await readSnapshot<PriceDayV1B>(key);
 if(existing?.dataDate===date&&JSON.stringify(existing.data.closes)===JSON.stringify(closes))return false;
 await writeSnapshot(key,{dataDate:date,sourceKey:priceKey,closes} satisfies PriceDayV1B,date);
 return true;
}

/** Refresh existing V1A dates; V1A's immutable event payload is never written. */
export async function matureSignalOutcomesV1B(){
 const [ledgerKeys,priceKeys]=await Promise.all([snapshotKeys(SIGNAL_HISTORY_V1A_PREFIX),snapshotKeys(dayPrefix)]);
 const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
 const usable=priceKeys.filter(k=>k.slice(dayPrefix.length)<=today);
 const days:PriceDayV1B[]=[];
 for(const key of usable){
  const s=await readSnapshot<PriceDayV1B>(key),date=key.slice(dayPrefix.length);
  if(!s||s.dataDate!==date||s.data.dataDate!==date||s.data.sourceKey!==priceKey)throw Error('OUTCOME_PRICE_SNAPSHOT_INVALID');
  days.push(s.data);
 }
 const summaries=[];
 for(const key of ledgerKeys){
  const source=await readSnapshot<SignalLedgerV1A>(key),date=key.slice(SIGNAL_HISTORY_V1A_PREFIX.length);
  if(!source||source.dataDate!==date||source.data.signalDate!==date||source.data.events.length===0||
   key!==signalHistoryKey(date))throw Error('OUTCOME_SOURCE_LEDGER_INVALID');
  const existing=await readSnapshot<OutcomeLedgerV1B>(outcomeKey(date));
  if(existing&&(existing.dataDate!==date||existing.data.version!==SIGNAL_OUTCOME_VERSION||
   existing.data.sourceLedgerKey!==key))throw Error('OUTCOME_LEDGER_INVALID');
  const events=calculateEventOutcomes(source.data.events,days,existing?.data);
  const ledger:OutcomeLedgerV1B={version:SIGNAL_OUTCOME_VERSION,signalDate:date,sourceLedgerKey:key,
   events,updatedAt:existing?.data.updatedAt??new Date().toISOString()};
  const changed=!existing||JSON.stringify(existing.data.events)!==JSON.stringify(events);
  if(changed){ledger.updatedAt=new Date().toISOString();await writeSnapshot(outcomeKey(date),ledger,date)}
  const counts=(n:5|10|20)=>({matured:events.filter(e=>e[`outcome${n}D`].status==='MATURED').length,
   pending:events.filter(e=>e[`outcome${n}D`].status==='PENDING').length,
   targetPriceMissing:events.filter(e=>e[`outcome${n}D`].status==='TARGET_PRICE_MISSING').length});
  summaries.push({signalDate:date,total:events.length,unique:new Set(events.map(e=>`${e.signalDate}:${e.symbol}:${e.direction}`)).size,
   outcome5D:counts(5),outcome10D:counts(10),outcome20D:counts(20),changed});
 }
 return summaries;
}

export async function readOutcomeSummaryV1B(date:string){
 const [source,outcomes]=await Promise.all([readSnapshot<SignalLedgerV1A>(signalHistoryKey(date)),
  readSnapshot<OutcomeLedgerV1B>(outcomeKey(date))]);
  if(!source||source.dataDate!==date||!outcomes||outcomes.dataDate!==date||
  outcomes.data.version!==SIGNAL_OUTCOME_VERSION||outcomes.data.sourceLedgerKey!==signalHistoryKey(date)||
  source.data.events.length!==outcomes.data.events.length)throw Error('OUTCOME_SNAPSHOT_UNAVAILABLE');
 const events=outcomes.data.events;
 const counts=(n:5|10|20)=>({pending:events.filter(e=>e[`outcome${n}D`].status==='PENDING').length,
  matured:events.filter(e=>e[`outcome${n}D`].status==='MATURED').length,
  targetPriceMissing:events.filter(e=>e[`outcome${n}D`].status==='TARGET_PRICE_MISSING').length});
 return {signalDate:date,total:events.length,unique:new Set(events.map(e=>`${e.signalDate}:${e.symbol}:${e.direction}`)).size,
  duplicates:events.length-new Set(events.map(e=>`${e.signalDate}:${e.symbol}:${e.direction}`)).size,
  outcome5D:counts(5),outcome10D:counts(10),outcome20D:counts(20)};
}
