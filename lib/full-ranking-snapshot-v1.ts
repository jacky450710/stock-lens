import type { AnomalyRankingRow } from './anomaly-intelligence-ranking-v1.ts';

export const FULL_RANKING_SNAPSHOT_KEY = 'anomaly-intelligence:phase10b-ranking-full:v1';
export const FULL_RANKING_SOURCE_VERSION = 'phase10b-ranking-v1';

export type FullRankingRecord = AnomalyRankingRow & {
  rankingPosition: number;
  sourceVersion: typeof FULL_RANKING_SOURCE_VERSION;
};
export type FullRankingSnapshotV1 = {
  sourceVersion: typeof FULL_RANKING_SOURCE_VERSION;
  dataDate: string;
  priceDataDate: string;
  institutionalSource: string;
  etfSource: string;
  buyRecords: FullRankingRecord[];
  sellRecords: FullRankingRecord[];
};
type CalculatedRanking = {
  status: 'READY' | 'DATE_MISMATCH';
  dataDate: string;
  priceDataDate: string;
  institutionalSource: string;
  etfSource: string;
  abnormalBuy: AnomalyRankingRow[];
  abnormalSell: AnomalyRankingRow[];
};
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** Projects the already sorted Phase 10B result without reclassifying or reordering it. */
export function fullRankingSnapshotV1(full: CalculatedRanking, expectedDate: string): FullRankingSnapshotV1 {
  if (full.status !== 'READY' || !/^\d{4}-\d{2}-\d{2}$/.test(expectedDate) ||
      full.dataDate !== expectedDate || full.priceDataDate !== expectedDate ||
      !Array.isArray(full.abnormalBuy) || !Array.isArray(full.abnormalSell))
    throw Error('FULL_RANKING_DATE_MISMATCH');
  const seen = new Set<string>();
  const project = (rows: AnomalyRankingRow[], direction: 'buy' | 'sell') => rows.map((row, index) => {
    const key = `${expectedDate}:${row.symbol}:${direction}`;
    if (!/^\d{4,6}$/.test(row.symbol) || !row.name || row.direction !== direction ||
        row.priceDataDate !== expectedDate || row.institutionalDataDate !== expectedDate ||
        !row.institutionalSignals?.length || !Array.isArray(row.etfSignals) ||
        !row.reasons?.length || row.signalStrength?.source !== 'same_day_institutional_participation' ||
        ![row.foreignNet,row.trustNet,row.dealerNet,row.totalNet,row.close,
          row.turnoverValue,row.institutionalEstimatedAmount,row.participationRatio].every(finite) ||
        row.close <= 0 || row.turnoverValue! <= 0 || seen.has(key)) throw Error('FULL_RANKING_ROW_INVALID');
    seen.add(key);
    return { ...row, rankingPosition:index+1, sourceVersion:FULL_RANKING_SOURCE_VERSION };
  });
  return {sourceVersion:FULL_RANKING_SOURCE_VERSION,dataDate:expectedDate,priceDataDate:expectedDate,
    institutionalSource:full.institutionalSource,etfSource:full.etfSource,
    buyRecords:project(full.abnormalBuy,'buy'),sellRecords:project(full.abnormalSell,'sell')};
}

export function validFullRankingSnapshotV1(snapshot: FullRankingSnapshotV1, expectedDate: string): boolean {
  try {
    if(snapshot.sourceVersion !== FULL_RANKING_SOURCE_VERSION ||
       !snapshot.institutionalSource || !snapshot.etfSource) return false;
    const checked = fullRankingSnapshotV1({...snapshot,status:'READY',
      abnormalBuy:snapshot.buyRecords,abnormalSell:snapshot.sellRecords},expectedDate);
    return checked.buyRecords.every((row,index)=>row.rankingPosition===index+1 &&
      snapshot.buyRecords[index].rankingPosition===index+1 && row.sourceVersion===snapshot.buyRecords[index].sourceVersion) &&
      checked.sellRecords.every((row,index)=>row.rankingPosition===index+1 &&
      snapshot.sellRecords[index].rankingPosition===index+1 && row.sourceVersion===snapshot.sellRecords[index].sourceVersion);
  } catch {return false}
}
