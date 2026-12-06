import { INSTITUTIONAL_ANOMALY_CONFIG } from './institutional-anomaly';

// Projection only: the Phase 5 snapshot remains the source of every metric.
export function selectAnomalyRanking(snapshot: any, institution: 'total' | 'trust', side: 'buy' | 'sell') {
  const unique = new Map<string, any>();
  const conflicts = new Set<string>();
  for (const record of snapshot?.records ?? []) {
    if ((!snapshot.perStockDates&&record.tradeDate !== snapshot.tradeDate) || record.institution !== institution) continue;
    const key = `${record.symbol}:${record.institution}:${record.tradeDate}`;
    const previous = unique.get(key);
    if (previous && JSON.stringify(previous) !== JSON.stringify(record)) conflicts.add(key);
    unique.set(key, record);
  }
  return [...unique.entries()].filter(([key, r]) => !conflicts.has(key)
    && r.status === 'VALID' && Number.isFinite(r.anomalyScore) && Number.isFinite(r.zScore)
    && Number.isFinite(r.netBuySell)
    && (side === 'buy'
      ? r.direction === 'BUY' && r.netBuySell > 0 && r.zScore >= INSTITUTIONAL_ANOMALY_CONFIG.zThreshold
      : r.direction === 'SELL' && r.netBuySell < 0 && r.zScore <= -INSTITUTIONAL_ANOMALY_CONFIG.zThreshold))
    .map(([, record]) => record)
    .sort((a, b) => b.anomalyScore - a.anomalyScore || Math.abs(b.zScore) - Math.abs(a.zScore)
      || (b.participation ?? -1) - (a.participation ?? -1) || a.symbol.localeCompare(b.symbol));
}
