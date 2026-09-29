import { ETF_SOURCES, compareFullHoldings, type EtfSymbol, type HoldingsSnapshot } from './etf-holdings.ts';

export type EtfSnapshotPair = { previous: HoldingsSnapshot; current: HoldingsSnapshot };
type Change = ReturnType<typeof compareFullHoldings>[number];
export type EtfResonanceHolding = Change & {
  etfSymbol: EtfSymbol;
  etfName: string;
  etfType: 'active' | 'passive';
  previousDate: string;
  currentDate: string;
};
export type StockEtfResonance = {
  stockSymbol: string;
  stockName: string;
  comparisonFrom: string;
  comparisonTo: string;
  etfs: EtfResonanceHolding[];
  addedEtfCount: number;
  reducedEtfCount: number;
  newEtfCount: number;
  removedEtfCount: number;
  activeAddedCount: number;
  activeReducedCount: number;
  passiveAddedCount: number;
  passiveReducedCount: number;
  resonanceDirection: 'added' | 'reduced' | 'mixed' | 'neutral';
  resonanceEtfCount: number;
  activePassiveResonance: { matched: boolean; direction: 'added' | 'reduced' | null };
  /** Sum of ETF percentage-point changes; never a currency flow or an AUM-weighted estimate. */
  aggregateWeightChange: number;
};
export type ExcludedEtf = {
  etfSymbol: EtfSymbol;
  previousDate: string;
  currentDate: string;
  reason: string;
};
export type EtfCapitalResonance = {
  comparisonFrom: string | null;
  comparisonTo: string | null;
  includedEtfs: EtfSymbol[];
  excludedEtfs: ExcludedEtf[];
  stocks: StockEtfResonance[];
  addedRanking: StockEtfResonance[];
  reducedRanking: StockEtfResonance[];
};

/**
 * Consumes issuer-verified canonical snapshots and the existing two-date comparator.
 * Each ETF compares its own latest verified pair. The displayed outer dates span
 * those independent intervals; every holding retains its issuer dates.
 * No holdings parser or independent change classification is defined here.
 */
export function calculateEtfCapitalResonance(pairs: readonly EtfSnapshotPair[]): EtfCapitalResonance {
  const seen = new Set<string>();
  const prepared = pairs.map(({ previous, current }) => {
    const symbol = current.etfSymbol;
    if (!Object.hasOwn(ETF_SOURCES, symbol) || seen.has(symbol) || previous.etfSymbol !== symbol) {
      throw Error('Unknown, duplicate, or mismatched ETF snapshot pair');
    }
    seen.add(symbol);
    // Reject incomplete snapshots even when another valid ETF pair is available.
    const changes = compareFullHoldings(previous, current);
    return { symbol: symbol as EtfSymbol, previous, current, changes };
  });
  const selected = prepared;
  const comparisonFrom = selected.length ? selected.map(item => item.previous.disclosureDate).sort()[0] : null;
  const comparisonTo = selected.length ? selected.map(item => item.current.disclosureDate).sort().at(-1)! : null;
  const excludedEtfs: ExcludedEtf[] = [];
  const byStock = new Map<string, { name: string; etfs: EtfResonanceHolding[] }>();
  for (const item of selected) {
    const fund = ETF_SOURCES[item.symbol];
    const names = new Map([
      ...item.previous.records.map(row => [row.stockSymbol, row.stockName] as const),
      ...item.current.records.map(row => [row.stockSymbol, row.stockName] as const),
    ]);
    for (const change of item.changes) {
      const name = names.get(change.stockSymbol);
      if (!name) throw Error('Canonical holdings missing stock name');
      const entry = byStock.get(change.stockSymbol) ?? { name, etfs: [] };
      entry.etfs.push({
        ...change, etfSymbol: item.symbol, etfName: fund.name, etfType: fund.type,
        previousDate: item.previous.disclosureDate, currentDate: item.current.disclosureDate,
      });
      byStock.set(change.stockSymbol, entry);
    }
  }
  const stocks: StockEtfResonance[] = [...byStock].map(([stockSymbol, { name, etfs }]) => {
    const count = (type: Change['changeType'], etfType?: EtfResonanceHolding['etfType']) =>
      etfs.filter(entry => entry.changeType === type && (!etfType || entry.etfType === etfType)).length;
    const addedEtfCount = count('added'), reducedEtfCount = count('reduced');
    const activeAddedCount = count('added', 'active'), activeReducedCount = count('reduced', 'active');
    const passiveAddedCount = count('added', 'passive'), passiveReducedCount = count('reduced', 'passive');
    const resonanceDirection: StockEtfResonance['resonanceDirection'] = addedEtfCount >= 2 && addedEtfCount > reducedEtfCount ? 'added'
      : reducedEtfCount >= 2 && reducedEtfCount > addedEtfCount ? 'reduced'
      : addedEtfCount && reducedEtfCount ? 'mixed' : 'neutral';
    const direction: 'added' | 'reduced' | null = activeAddedCount && passiveAddedCount ? 'added'
      : activeReducedCount && passiveReducedCount ? 'reduced' : null;
    return {
      stockSymbol, stockName: name, comparisonFrom: comparisonFrom!, comparisonTo: comparisonTo!,
      etfs: etfs.sort((a, b) => a.etfSymbol.localeCompare(b.etfSymbol)),
      addedEtfCount, reducedEtfCount, newEtfCount: count('new'), removedEtfCount: count('removed'),
      activeAddedCount, activeReducedCount, passiveAddedCount, passiveReducedCount,
      resonanceDirection, resonanceEtfCount: resonanceDirection === 'added' ? addedEtfCount
        : resonanceDirection === 'reduced' ? reducedEtfCount : 0,
      activePassiveResonance: { matched: direction !== null, direction },
      aggregateWeightChange: etfs.reduce((total, entry) => total + entry.weightChange, 0),
    };
  });
  const rank = (direction: 'added' | 'reduced') => stocks.filter(row => row.resonanceDirection === direction)
    .sort((a, b) =>
      (direction === 'added' ? b.addedEtfCount - a.addedEtfCount : b.reducedEtfCount - a.reducedEtfCount) ||
      Number(b.activePassiveResonance.matched) - Number(a.activePassiveResonance.matched) ||
      Math.abs(b.aggregateWeightChange) - Math.abs(a.aggregateWeightChange) ||
      a.stockSymbol.localeCompare(b.stockSymbol));
  return {
    comparisonFrom, comparisonTo, includedEtfs: selected.map(item => item.symbol).sort(),
    excludedEtfs, stocks: stocks.sort((a, b) => a.stockSymbol.localeCompare(b.stockSymbol)),
    addedRanking: rank('added'), reducedRanking: rank('reduced'),
  };
}
