import { readSnapshot, writeSnapshot } from './server-snapshot.ts';
import { FULL_RANKING_SNAPSHOT_KEY, validFullRankingSnapshotV1,
  type FullRankingRecord, type FullRankingSnapshotV1 } from './full-ranking-snapshot-v1.ts';

export const SIGNAL_HISTORY_V1A_PREFIX = 'signal-history:event-ledger:v1a:';
export const signalHistoryKey = (date: string) => `${SIGNAL_HISTORY_V1A_PREFIX}${date}`;

export type SignalEventV1A = Pick<FullRankingRecord,
  'symbol' | 'name' | 'direction' | 'rankingPosition' | 'signalStrength' |
  'institutionalSignals' | 'etfSignals' | 'reasons' | 'foreignNet' | 'trustNet' |
  'dealerNet' | 'totalNet' | 'close' | 'turnoverValue' |
  'institutionalEstimatedAmount' | 'participationRatio' | 'priceDataDate' |
  'institutionalDataDate' | 'sourceVersion'> & { signalDate: string; capturedAt: string };

export type SignalLedgerV1A = {
  sourceVersion: 'signal-history-v1a';
  signalDate: string;
  sourceSnapshotKey: typeof FULL_RANKING_SNAPSHOT_KEY;
  events: SignalEventV1A[];
};

const eventKey = (row: SignalEventV1A) => `${row.signalDate}:${row.symbol}:${row.direction}`;
function requireLedger(ledger: SignalLedgerV1A, date: string, buy: number, sell: number) {
  if (ledger.sourceVersion !== 'signal-history-v1a' || ledger.signalDate !== date ||
      ledger.sourceSnapshotKey !== FULL_RANKING_SNAPSHOT_KEY || !Array.isArray(ledger.events) ||
      ledger.events.length !== buy + sell ||
      ledger.events.filter(x => x.direction === 'buy').length !== buy ||
      ledger.events.filter(x => x.direction === 'sell').length !== sell ||
      new Set(ledger.events.map(eventKey)).size !== ledger.events.length ||
      ledger.events.some(x => x.signalDate !== date || x.priceDataDate !== date ||
        x.institutionalDataDate !== date || !x.capturedAt)) throw Error('SIGNAL_LEDGER_INVALID');
}

function fromRecord(row: FullRankingRecord, signalDate: string, capturedAt: string): SignalEventV1A {
  return {signalDate, symbol:row.symbol, name:row.name, direction:row.direction,
    rankingPosition:row.rankingPosition, signalStrength:row.signalStrength,
    institutionalSignals:row.institutionalSignals, etfSignals:row.etfSignals,
    reasons:row.reasons, foreignNet:row.foreignNet, trustNet:row.trustNet,
    dealerNet:row.dealerNet, totalNet:row.totalNet, close:row.close,
    turnoverValue:row.turnoverValue, institutionalEstimatedAmount:row.institutionalEstimatedAmount,
    participationRatio:row.participationRatio, priceDataDate:row.priceDataDate,
    institutionalDataDate:row.institutionalDataDate, sourceVersion:row.sourceVersion,
    capturedAt};
}

/** Source is the exact full snapshot readback. An existing day's ledger is never appended to. */
export async function captureSignalHistoryV1A() {
  const source = await readSnapshot<FullRankingSnapshotV1>(FULL_RANKING_SNAPSHOT_KEY);
  const full = source?.data, date = source?.dataDate;
  if (!full || !date || !validFullRankingSnapshotV1(full,date) || full.dataDate !== date)
    throw Error('SIGNAL_HISTORY_SOURCE_OR_DATE_INVALID');
  const buy = full.buyRecords.length, sell = full.sellRecords.length;
  const key = signalHistoryKey(date);
  const previous = await readSnapshot<SignalLedgerV1A>(key);
  if (previous) {
    requireLedger(previous.data,date,buy,sell);
    if (previous.dataDate !== date) throw Error('SIGNAL_LEDGER_DATE_MISMATCH');
    return {ledger:previous.data, added:0, source:full};
  }
  const capturedAt = new Date().toISOString();
  const ledger: SignalLedgerV1A = {sourceVersion:'signal-history-v1a',signalDate:date,
    sourceSnapshotKey:FULL_RANKING_SNAPSHOT_KEY,
    events:[...full.buyRecords,...full.sellRecords].map(row => fromRecord(row,date,capturedAt))};
  requireLedger(ledger,date,buy,sell);
  await writeSnapshot(key,ledger,date);
  const stored = await readSnapshot<SignalLedgerV1A>(key);
  if (!stored || stored.dataDate !== date) throw Error('SIGNAL_LEDGER_READBACK_FAILED');
  requireLedger(stored.data,date,buy,sell);
  return {ledger:stored.data, added:stored.data.events.length, source:full};
}

export function signalHistorySummary(ledger: SignalLedgerV1A, source: FullRankingSnapshotV1, added: number) {
  const buyEvents=ledger.events.filter(row => row.direction === 'buy');
  const sellEvents=ledger.events.filter(row => row.direction === 'sell');
  const fields=['signalDate','symbol','name','direction','rankingPosition','signalStrength',
    'institutionalSignals','etfSignals','reasons','foreignNet','trustNet','dealerNet','totalNet',
    'close','turnoverValue','institutionalEstimatedAmount','participationRatio',
    'priceDataDate','institutionalDataDate','sourceVersion'] as const;
  const same=(event: SignalEventV1A, original: FullRankingRecord) =>
    fields.every(field => JSON.stringify(event[field]) ===
      JSON.stringify(field === 'signalDate' ? source.dataDate : original[field]));
  const sample=(events:SignalEventV1A[],records:FullRankingRecord[]) => events.slice(0,3).map((row,i)=>({
    signalDate:row.signalDate,symbol:row.symbol,name:row.name,direction:row.direction,
    rankingPosition:row.rankingPosition,priceDataDate:row.priceDataDate,
    institutionalDataDate:row.institutionalDataDate,participationRatio:row.participationRatio,
    institutionalSignals:row.institutionalSignals,etfSignals:row.etfSignals,reasons:row.reasons,
    matchesFullSnapshot:same(row,records[i]),capturedAt:row.capturedAt,
  }));
  return {signalDate:ledger.signalDate,sourceSnapshotKey:ledger.sourceSnapshotKey,
    buySource:source.buyRecords.length,sellSource:source.sellRecords.length,
    buyEvents:buyEvents.length,sellEvents:sellEvents.length,total:ledger.events.length,
    uniqueKeys:new Set(ledger.events.map(eventKey)).size,
    duplicates:ledger.events.length-new Set(ledger.events.map(eventKey)).size,added,
    buySample:sample(buyEvents,source.buyRecords),sellSample:sample(sellEvents,source.sellRecords)};
}
