import type { CanonicalMarketRecord } from './canonical-market.ts';
import type { readAnomalyIntelligenceV1 } from './anomaly-intelligence-reader.ts';
import type { AnomalyIntelligenceRow } from './anomaly-intelligence-v1.ts';

export type AnomalyRankingRow = AnomalyIntelligenceRow & {
  close: number;
  changePercent: number | null;
  direction: 'buy' | 'sell';
};

/** Phase 10A is the only signal engine; this layer filters, joins and orders its output. */
export function buildAnomalyRankingV1(
  intelligence: Awaited<ReturnType<typeof readAnomalyIntelligenceV1>>,
  prices: readonly CanonicalMarketRecord[],
  priceSnapshotDate: string,
  timing?: Record<string,number>,
) {
  const joinedAt=performance.now();
  const institutionalDate = intelligence.institutionalDataDate;
  if (intelligence.priceDataDate !== priceSnapshotDate || priceSnapshotDate !== institutionalDate)
    return { dataDate: institutionalDate, priceDataDate: priceSnapshotDate,
      institutionalSource: intelligence.institutionalSource, etfSource: intelligence.etfSource,
      status: 'DATE_MISMATCH' as const, abnormalBuy: [] as AnomalyRankingRow[], abnormalSell: [] as AnomalyRankingRow[] };

  const priceBySymbol = new Map<string, CanonicalMarketRecord | null>();
  for (const price of prices) {
    if (price.tradeDate !== priceSnapshotDate || price.status !== 'valid') continue;
    priceBySymbol.set(price.symbol, priceBySymbol.has(price.symbol) ? null : price);
  }
  const buy: AnomalyRankingRow[] = [], sell: AnomalyRankingRow[] = [];
  const seen = new Set<string>();
  for (const row of intelligence.rows) {
    if (seen.has(row.symbol)) continue;
    seen.add(row.symbol);
    const price = priceBySymbol.get(row.symbol);
    if (!price || row.priceDataDate !== institutionalDate || row.institutionalDataDate !== institutionalDate ||
      !row.institutionalSignals.length || row.signalStrength.source !== 'same_day_institutional_participation' ||
      typeof row.participationRatio !== 'number' || !Number.isFinite(row.participationRatio) ||
      typeof row.turnoverValue !== 'number' || row.turnoverValue <= 0 ||
      typeof price.close !== 'number' || price.close <= 0 ||
      typeof row.totalNet !== 'number' || !Number.isFinite(row.totalNet) ||
      (row.totalNet > 0 ? 'buy' : row.totalNet < 0 ? 'sell' : null) !== row.signalStrength.direction) continue;
    const ranked: AnomalyRankingRow = {
      ...row, close: price.close, changePercent: price.changePercent,
      direction: row.signalStrength.direction,
    } as AnomalyRankingRow;
    (ranked.direction === 'buy' ? buy : sell).push(ranked);
  }
  const order = (side: 'buy' | 'sell') => (a: AnomalyRankingRow, b: AnomalyRankingRow) => {
    const signal = side === 'buy' ? '法人異常買超' : '法人異常賣超';
    const tier = Number(b.institutionalSignals.includes(signal)) - Number(a.institutionalSignals.includes(signal));
    return tier || Math.abs(b.participationRatio!) - Math.abs(a.participationRatio!) || a.symbol.localeCompare(b.symbol);
  };
  if(timing)timing.priceJoin=performance.now()-joinedAt;
  const sortStarted=performance.now();
  const abnormalBuy=buy.sort(order('buy')),abnormalSell=sell.sort(order('sell'));
  if(timing)timing.buySellSorting=performance.now()-sortStarted;
  return { dataDate: institutionalDate, priceDataDate: priceSnapshotDate,
    institutionalSource: intelligence.institutionalSource, etfSource: intelligence.etfSource,
    status: 'READY' as const, abnormalBuy, abnormalSell };
}
