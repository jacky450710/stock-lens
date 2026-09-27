const symbols = ['2308', '2330', '2454', '2303', '2345'] as const;
import { rankAnomalyIntelligenceV1, type AnomalyIntelligenceRow } from './anomaly-intelligence-v1.ts';
import type { CanonicalMarketRecord } from './canonical-market.ts';

type DailyRow = {
  id: string;
  tradeDate: string;
  foreign: number;
  trust: number;
  dealer: number;
  total: number;
};

/** A bounded projection of the existing snapshot, without its market-wide payload. */
export function phase10aDiagnostic(snapshot: {
  dataDate: string | null;
  data: { tradeDate: string; dailyRows: DailyRow[]; records: unknown[] };
}) {
  const { data, dataDate } = snapshot;
  if (!dataDate || data.tradeDate !== dataDate || !Array.isArray(data.dailyRows) || !Array.isArray(data.records)) {
    throw new Error('PHASE10A_INVALID_SNAPSHOT');
  }
  const bySymbol = new Map<string, DailyRow>();
  for (const row of data.dailyRows) {
    if (typeof row.id === 'string' && !bySymbol.has(row.id)) bySymbol.set(row.id, row);
  }
  return {
    dataDate,
    dailyRowsLength: data.dailyRows.length,
    uniqueSymbols: bySymbol.size,
    recordsLength: data.records.length,
    lookups: symbols.map(symbol => {
      const row = bySymbol.get(symbol);
      return row ? {
        symbol, found: true,
        foreignNet: row.foreign, trustNet: row.trust,
        dealerNet: row.dealer, totalNet: row.total,
        institutionalDataDate: row.tradeDate,
      } : {
        symbol, found: false,
        foreignNet: null, trustNet: null, dealerNet: null, totalNet: null,
        institutionalDataDate: null,
      };
    }),
  };
}

/** Project two strongest real same-day signals; the canonical engine selects them. */
export function phase10aSignalDiagnostic(
  intelligence: {
    institutionalDataDate: string;
    priceDataDate: string | null;
    etfSource: string;
    rows: AnomalyIntelligenceRow[];
  },
  prices: readonly CanonicalMarketRecord[],
) {
  const bySymbol = new Map(prices.map(row => [row.symbol, row]));
  const project = (row: AnomalyIntelligenceRow | undefined) => {
    if (!row) return null;
    const price = bySymbol.get(row.symbol);
    return {
      symbol: row.symbol, name: row.name,
      priceDataDate: row.priceDataDate, institutionalDataDate: row.institutionalDataDate,
      foreignNet: row.foreignNet, trustNet: row.trustNet,
      dealerNet: row.dealerNet, totalNet: row.totalNet,
      close: price?.tradeDate === row.priceDataDate ? price.close : null,
      turnoverValue: row.turnoverValue,
      institutionalEstimatedAmount: row.institutionalEstimatedAmount,
      participationRatio: row.participationRatio,
      institutionalSignals: row.institutionalSignals, etfSignals: row.etfSignals,
      signalStrength: row.signalStrength, reasons: row.reasons,
    };
  };
  const buy = project(rankAnomalyIntelligenceV1(intelligence.rows, 'buy')[0]);
  const sell = project(rankAnomalyIntelligenceV1(intelligence.rows, 'sell')[0]);
  const validRatio = (sample: typeof buy) => !!(sample &&
    sample.priceDataDate === sample.institutionalDataDate &&
    sample.priceDataDate === intelligence.institutionalDataDate &&
    typeof sample.close === 'number' && sample.close > 0 &&
    typeof sample.turnoverValue === 'number' && sample.turnoverValue > 0 &&
    typeof sample.totalNet === 'number' &&
    typeof sample.institutionalEstimatedAmount === 'number' &&
    typeof sample.participationRatio === 'number' &&
    Math.abs(sample.institutionalEstimatedAmount - sample.totalNet * sample.close) < 0.000001 &&
    Math.abs(sample.participationRatio - sample.institutionalEstimatedAmount / sample.turnoverValue * 100) < 1e-9);
  const abnormal = (row: AnomalyIntelligenceRow) => row.institutionalSignals.includes('法人異常買超') ||
    row.institutionalSignals.includes('法人異常賣超');
  const stale = intelligence.rows.find(row => row.symbol === '6770');
  const dateGuard = intelligence.rows.every(row => !abnormal(row) ||
    row.priceDataDate === row.institutionalDataDate && row.priceDataDate === intelligence.institutionalDataDate);
  const staleGuard = !stale || (
    stale.institutionalDataDate !== '2026-09-18' &&
    !stale.reasons.some(reason => reason.includes('2026-09-18')) &&
    (stale.institutionalDataDate === intelligence.institutionalDataDate || !abnormal(stale))
  );
  return {
    realAbnormalBuy: buy, realAbnormalSell: sell,
    priceDataDate: intelligence.priceDataDate,
    etfSource: intelligence.etfSource,
    stale6770: stale ? { found: true, priceDataDate: stale.priceDataDate,
      institutionalDataDate: stale.institutionalDataDate,
      institutionalSignals: stale.institutionalSignals } : { found: false },
    validation: {
      participationRatio: validRatio(buy) && validRatio(sell) ? 'PASS' : 'FAIL',
      institutionalSignals: !!(buy?.institutionalSignals.includes('法人異常買超') &&
        sell?.institutionalSignals.includes('法人異常賣超')) ? 'PASS' : 'FAIL',
      etfSignals: intelligence.etfSource === 'Phase 9 canonical ETF resonance' ? 'PASS' : 'FAIL',
      dateGuard: dateGuard && !!buy && !!sell ? 'PASS' : 'FAIL',
      stale6770Guard: staleGuard ? 'PASS' : 'FAIL',
    },
  };
}
