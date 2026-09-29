import type { FullRankingSnapshotV1 } from './full-ranking-snapshot-v1.ts';

/** Only a bounded readback summary; never returns the full ranking records. */
export function fullRankingDiagnostic(snapshot: FullRankingSnapshotV1, dataDate: string | null, chunkCount: number) {
  const buy = Array.isArray(snapshot?.buyRecords) ? snapshot.buyRecords : [];
  const sell = Array.isArray(snapshot?.sellRecords) ? snapshot.sellRecords : [];
  const keys = (rows: typeof buy, direction: 'buy' | 'sell') =>
    rows.map(row => `${dataDate}:${row.symbol}:${direction}`);
  const buyKeys = keys(buy, 'buy');
  const sellKeys = keys(sell, 'sell');
  const sample = (rows: typeof buy) => rows.slice(0, 3).map(row => ({
    symbol: row.symbol, name: row.name, direction: row.direction,
    rankingPosition: row.rankingPosition,
    priceDataDate: row.priceDataDate, institutionalDataDate: row.institutionalDataDate,
    participationRatio: row.participationRatio,
    institutionalSignalsCount: row.institutionalSignals?.length ?? null,
    etfSignalsCount: row.etfSignals?.length ?? null,
    reasonsCount: row.reasons?.length ?? null,
  }));
  return {
    snapshotExists: true, dataDate, chunkCount,
    buyCount: buy.length, sellCount: sell.length,
    buyUniqueKeys: new Set(buyKeys).size, sellUniqueKeys: new Set(sellKeys).size,
    duplicateCount: buy.length + sell.length - new Set([...buyKeys, ...sellKeys]).size,
    buySample: sample(buy), sellSample: sample(sell),
    isTop30Truncated: buy.length <= 30 && sell.length <= 30,
    sourceVersion: snapshot.sourceVersion ?? null,
  };
}
