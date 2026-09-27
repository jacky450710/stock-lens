export type EtfSymbol = '0050' | '0056' | '00878' | '00981A';
export type Filter = 'all' | 'added' | 'reduced' | 'new' | 'removed';
export type Holding = { stockSymbol: string; stockName: string; weight: number; disclosureDate: string };
export type Change = { stockSymbol: string; previousWeight: number; currentWeight: number; weightChange: number; changeType: Exclude<Filter, 'all'> | 'unchanged' };
export type EtfData = {
  status: string; complete: boolean; changeStatus: string;
  fund: { id: EtfSymbol; name: string; issuer: string; type: 'active' | 'passive'; source: string };
  disclosureDate: string; previousDisclosureDate: string | null;
  expectedCount: number; previousExpectedCount: number | null; weightTotal: number;
  holdings: Holding[]; previousHoldings: Holding[] | null; weightChanges: Change[] | null; method: string;
};
export const percent = (value: number) => `${value.toFixed(2)}%`;

// The issuer adapters and canonical comparator establish completeness and changes.
// Guard the UI again against partial or inconsistent API responses.
export function full(rows: Holding[] | null, expected: number | null, date: string | null): rows is Holding[] {
  return Boolean(date && Number.isInteger(expected) && expected! > 0 && Array.isArray(rows) && rows.length === expected &&
    new Set(rows.map(row => row.stockSymbol)).size === expected &&
    rows.every(row => row.stockSymbol && row.stockName && row.disclosureDate === date &&
      Number.isFinite(row.weight) && row.weight >= 0 && row.weight <= 100));
}
export function verified(data: EtfData | null): data is EtfData {
  if (!data || data.status !== 'READY' || !data.complete || data.changeStatus !== 'READY' ||
    !full(data.holdings, data.expectedCount, data.disclosureDate) ||
    !full(data.previousHoldings, data.previousExpectedCount, data.previousDisclosureDate) ||
    !data.previousDisclosureDate || data.previousDisclosureDate >= data.disclosureDate ||
    !Array.isArray(data.weightChanges)) return false;
  const union = new Set([...data.holdings.map(row => row.stockSymbol), ...data.previousHoldings.map(row => row.stockSymbol)]);
  return data.weightChanges.length === union.size && new Set(data.weightChanges.map(row => row.stockSymbol)).size === union.size &&
    data.weightChanges.every(row => union.has(row.stockSymbol) && Number.isFinite(row.currentWeight) &&
      Number.isFinite(row.previousWeight) && Number.isFinite(row.weightChange) &&
      ['added', 'reduced', 'new', 'removed', 'unchanged'].includes(row.changeType));
}
export function selectEtfRows(data: EtfData, filter: Filter) {
  if (!verified(data)) return [];
  const names = new Map([
    ...data.previousHoldings!.map(row => [row.stockSymbol, row.stockName] as const),
    ...data.holdings.map(row => [row.stockSymbol, row.stockName] as const),
  ]);
  return data.weightChanges!.filter(row => filter === 'all' ? row.changeType !== 'removed' : row.changeType === filter)
    .map(row => ({ ...row, stockName: names.get(row.stockSymbol)! }))
    .sort((a, b) => b.currentWeight - a.currentWeight || a.stockSymbol.localeCompare(b.stockSymbol));
}
