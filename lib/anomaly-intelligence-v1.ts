import { INSTITUTIONAL_ANOMALY_CONFIG } from './institutional-anomaly.ts';
import type { CanonicalMarketRecord } from './canonical-market.ts';
import type { EtfCapitalResonance, StockEtfResonance } from './etf-resonance.ts';

export type InstitutionalSignal =
  | '法人異常買超' | '法人異常賣超' | '外資主導' | '投信主導' | '自營商主導'
  | '外資＋投信同向買超' | '外資＋投信同向賣超'
  | '三大法人同步買超' | '三大法人同步賣超';
export type EtfSignal = 'ETF 同步加碼' | 'ETF 同步減碼' | 'ETF 多空分歧' | 'Active × Passive 同向';
export type CanonicalInstitutionalDaily = {
  tradeDate: string;
  institutionalDataDate: string;
  dailyRows: Array<{ id: string; name: string; tradeDate: string; foreign: number; trust: number; dealer: number; total: number }>;
};
export type AnomalyIntelligenceRow = {
  symbol: string; name: string;
  priceDataDate: string | null; institutionalDataDate: string | null;
  foreignNet: number | null; trustNet: number | null; dealerNet: number | null; totalNet: number | null;
  institutionalEstimatedAmount: number | null; turnoverValue: number | null; participationRatio: number | null;
  institutionalSignals: InstitutionalSignal[]; etfSignals: EtfSignal[];
  etfCount: number; activePassive: { matched: boolean; direction: 'added' | 'reduced' | null };
  etfPreviousDate: string | null; etfCurrentDate: string | null;
  signalStrength: { source: 'same_day_institutional_participation' | 'etf_resonance_only' | 'unavailable';
    absoluteParticipationPct: number | null; anomalyThresholdPct: number; direction: 'buy' | 'sell' | null };
  reasons: string[];
};

// Uses the established same-day participation reference and liquidity floor. This is
// a one-day indicator, never a substitute for the guarded 20-day Z-score ranking.
export const PARTICIPATION_THRESHOLD_PCT = 5;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const date = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** No historical anomaly score and no inferred zero for absent prices or institutions. */
export function calculateAnomalyIntelligenceV1(
  institutional: CanonicalInstitutionalDaily | null,
  prices: readonly CanonicalMarketRecord[],
  etf: EtfCapitalResonance | null,
): AnomalyIntelligenceRow[] {
  const currentDate = date(institutional?.tradeDate) && institutional?.tradeDate === institutional?.institutionalDataDate
    ? institutional.tradeDate : null;
  const inst = new Map<string, CanonicalInstitutionalDaily['dailyRows'][number] | null>();
  for (const row of institutional?.dailyRows ?? []) {
    if (!/^\d{4,6}$/.test(row.id) || row.tradeDate !== currentDate ||
      ![row.foreign, row.trust, row.dealer, row.total].every(finite) ||
      row.foreign + row.trust + row.dealer !== row.total) continue;
    // Duplicate symbols, including identical rows, cannot silently inflate a signal.
    inst.set(row.id, inst.has(row.id) ? null : row);
  }
  const priceBySymbol = new Map<string, CanonicalMarketRecord | null>();
  for (const row of prices) {
    if (!/^\d{4,6}$/.test(row.symbol)) continue;
    priceBySymbol.set(row.symbol, priceBySymbol.has(row.symbol) ? null : row);
  }
  const etfBySymbol = new Map<string, StockEtfResonance>();
  // Dates and snapshot completeness were verified by Phase 9. Never accept a
  // subset of an excluded cohort, or a self-described partial resonance result.
  if (etf && etf.includedEtfs.length && !etf.excludedEtfs.length &&
    date(etf.comparisonFrom) && date(etf.comparisonTo) && etf.comparisonFrom < etf.comparisonTo) {
    for (const row of etf.stocks) {
      if (row.comparisonFrom === etf.comparisonFrom && row.comparisonTo === etf.comparisonTo && !etfBySymbol.has(row.stockSymbol))
        etfBySymbol.set(row.stockSymbol, row);
    }
  }
  const symbols = new Set([...inst.keys(), ...etfBySymbol.keys()]);
  return [...symbols].sort().map(symbol => {
    const daily = inst.get(symbol) ?? null;
    const price = priceBySymbol.get(symbol) ?? null;
    const holding = etfBySymbol.get(symbol);
    const priceDataDate = date(price?.tradeDate) ? price.tradeDate : null;
    const institutionalDataDate = daily?.tradeDate ?? currentDate;
    const sameDay = !!(daily && price?.status === 'valid' && priceDataDate && priceDataDate === currentDate &&
      finite(price.close) && price.close > 0 && finite(price.turnoverValue) && price.turnoverValue > 0);
    const institutionalEstimatedAmount = sameDay ? daily.total * price!.close! : null;
    const turnoverValue = sameDay ? price!.turnoverValue : null;
    const participationRatio = sameDay ? institutionalEstimatedAmount! / turnoverValue! * 100 : null;
    const institutionalSignals: InstitutionalSignal[] = [];
    const etfSignals: EtfSignal[] = [];
    const reasons: string[] = [];
    if (sameDay) {
      const magnitude = Math.abs(participationRatio!);
      const label = `同日法人淨買賣超 ${daily.total} 股 × 收盤價 ${price!.close} 元 ÷ 成交金額 ${turnoverValue} 元 = ${participationRatio!.toFixed(3)}%；日期 ${currentDate}`;
      reasons.push(label);
      if (turnoverValue! >= INSTITUTIONAL_ANOMALY_CONFIG.liquidity.turnover && magnitude >= PARTICIPATION_THRESHOLD_PCT) {
        institutionalSignals.push(daily.total > 0 ? '法人異常買超' : '法人異常賣超');
        reasons.push(`單日法人參與率絕對值達 ${PARTICIPATION_THRESHOLD_PCT}%，成交金額至少 ${INSTITUTIONAL_ANOMALY_CONFIG.liquidity.turnover} 元`);
      }
      const parts = [['foreign', daily.foreign, '外資主導'], ['trust', daily.trust, '投信主導'], ['dealer', daily.dealer, '自營商主導']] as const;
      const leader = [...parts].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
      if (daily.total !== 0 && leader[0][1] !== 0 && Math.sign(leader[0][1]) === Math.sign(daily.total) &&
        Math.abs(leader[0][1]) > Math.abs(leader[1][1])) {
        institutionalSignals.push(leader[0][2]);
        reasons.push(`${leader[0][2]}：其淨股數絕對值大於另兩類，且與法人合計同向`);
      }
      if (daily.foreign > 0 && daily.trust > 0) institutionalSignals.push('外資＋投信同向買超');
      if (daily.foreign < 0 && daily.trust < 0) institutionalSignals.push('外資＋投信同向賣超');
      if (daily.foreign > 0 && daily.trust > 0 && daily.dealer > 0) institutionalSignals.push('三大法人同步買超');
      if (daily.foreign < 0 && daily.trust < 0 && daily.dealer < 0) institutionalSignals.push('三大法人同步賣超');
      if (institutionalSignals.some(signal => signal.includes('同向') || signal.includes('同步')))
        reasons.push(`外資 ${daily.foreign} 股、投信 ${daily.trust} 股、自營商 ${daily.dealer} 股；皆為 ${currentDate} 法人單日資料`);
    } else {
      reasons.push(daily ? `法人日期 ${institutionalDataDate} 與有效行情日期 ${priceDataDate ?? '未取得'} 不一致或收盤價／成交金額未驗證；當日法人訊號暫停` :
        `未取得 ${currentDate ?? '最新有效日'} 可驗證的單日法人股數；法人訊號暫停`);
    }
    if (holding) {
      if (holding.resonanceDirection === 'added') etfSignals.push('ETF 同步加碼');
      if (holding.resonanceDirection === 'reduced') etfSignals.push('ETF 同步減碼');
      if (holding.resonanceDirection === 'mixed') etfSignals.push('ETF 多空分歧');
      if (holding.activePassiveResonance.matched) etfSignals.push('Active × Passive 同向');
      reasons.push(`ETF ${holding.comparisonFrom} → ${holding.comparisonTo}：${holding.etfs.map(e => `${e.etfSymbol} ${e.changeType}（權重變化 ${e.weightChange} 個百分點）`).join('、')}；權重變化不是實際資金或買賣金額`);
    }
    return {
      symbol, name: daily?.name || price?.name || holding?.stockName || symbol,
      priceDataDate, institutionalDataDate,
      foreignNet: daily?.foreign ?? null, trustNet: daily?.trust ?? null, dealerNet: daily?.dealer ?? null, totalNet: daily?.total ?? null,
      institutionalEstimatedAmount, turnoverValue, participationRatio, institutionalSignals, etfSignals,
      etfCount: holding?.resonanceEtfCount ?? 0, activePassive: holding?.activePassiveResonance ?? { matched: false, direction: null },
      etfPreviousDate: holding?.comparisonFrom ?? null, etfCurrentDate: holding?.comparisonTo ?? null,
      signalStrength: { source: participationRatio !== null ? 'same_day_institutional_participation' : holding ? 'etf_resonance_only' : 'unavailable',
        absoluteParticipationPct: participationRatio === null ? null : Math.abs(participationRatio),
        anomalyThresholdPct: PARTICIPATION_THRESHOLD_PCT, direction: participationRatio === null || daily?.total === 0 ? null : daily!.total > 0 ? 'buy' : 'sell' },
      reasons,
    };
  });
}

/** Transparent one-day ranking. Missing ratios never become zero-strength entries. */
export function rankAnomalyIntelligenceV1(rows: readonly AnomalyIntelligenceRow[], side: 'buy' | 'sell') {
  const signal = side === 'buy' ? '法人異常買超' : '法人異常賣超';
  return rows.filter(row => row.institutionalSignals.includes(signal) && row.participationRatio !== null)
    .sort((a, b) => Math.abs(b.participationRatio!) - Math.abs(a.participationRatio!) || a.symbol.localeCompare(b.symbol));
}
