import { calculateEtfCapitalResonance, type EtfCapitalResonance, type EtfSnapshotPair, type StockEtfResonance } from './etf-resonance.ts';
import type { Holding, HoldingsSnapshot } from './etf-holdings.ts';
import { verified, type EtfData } from './etf-view.ts';

export type ResonanceFilter = 'all' | 'added' | 'reduced' | 'activePassive';
const symbols = ['0050', '0056', '00878', '00981A'];

/** The canonical ETF API is the sole source. No alternate holdings or change parser. */
export function resonanceFromCanonicalResponses(responses: EtfData[]): EtfCapitalResonance {
  if (responses.length !== symbols.length ||
    new Set(responses.map(response => response?.fund?.id)).size !== symbols.length ||
    responses.some(response => !symbols.includes(response?.fund?.id))) {
    throw Error('Four distinct canonical ETF responses required');
  }
  const pairs: EtfSnapshotPair[] = responses.map(response => {
    if (!verified(response)) throw Error('Incomplete canonical ETF holdings');
    const previous: HoldingsSnapshot = {
      etfSymbol: response.fund.id,
      disclosureDate: response.previousDisclosureDate!,
      expectedCount: response.previousExpectedCount!,
      complete: true,
      records: response.previousHoldings! as Holding[],
    };
    const current: HoldingsSnapshot = {
      etfSymbol: response.fund.id,
      disclosureDate: response.disclosureDate,
      expectedCount: response.expectedCount,
      complete: true,
      records: response.holdings as Holding[],
    };
    return { previous, current };
  });
  const result = calculateEtfCapitalResonance(pairs);
  if (result.excludedEtfs.length || result.includedEtfs.length !== symbols.length) {
    throw Error('ETF disclosure dates do not share a comparable interval');
  }
  return result;
}

/** Reuses Data Layer ordering for both directional rankings; never computes a UI score. */
export function resonanceCards(data: EtfCapitalResonance, filter: ResonanceFilter): StockEtfResonance[] {
  if (filter === 'added') return data.addedRanking;
  if (filter === 'reduced') return data.reducedRanking;
  const all = [
    ...data.addedRanking, ...data.reducedRanking,
    ...data.stocks.filter(row => row.resonanceDirection === 'mixed'),
    ...data.stocks.filter(row => row.resonanceDirection === 'neutral' && (row.newEtfCount || row.removedEtfCount)),
  ];
  return filter === 'activePassive' ? all.filter(row => row.activePassiveResonance.matched) : all;
}
