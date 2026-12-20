import {validDate} from './data-integrity';
import {isoWeek} from './timeframes';

export const TDCC_THRESHOLDS = {gt: [400, 600, 800, 1000], lte: [50, 100, 200, 400]} as const;
export const TDCC_DEFAULTS = {gt: 1000, lte: 400} as const;
type Pair = readonly [ratio: number, holders: number];
export type TdccMetric = 'ratio' | 'holders';
export type TdccWeek = {
  date: string;
  totalHolders: number;
  gt: Pair[];
  lte: Pair[];
};
export type TdccSelection = {gt: number; lte: number};
type PriceBar = {date: string; close: number; provisional?: boolean};
type ChartBar = {date: string; tradeDate?: string; endTime?: string; provisional?: boolean};

export function tdccSymbolFromUrl(url: URL) {
  const symbol = url.searchParams.get('symbol');
  return symbol && /^(?:[1-9][0-9]{3}|00[0-9]{2,4}[A-Z]?)$/.test(symbol) &&
    url.search === '?symbol=' + symbol ? symbol : null;
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

function matches(input: unknown, expected: readonly unknown[]) {
  return Array.isArray(input) && input.length === expected.length && expected.every((v, i) => v === input[i]);
}

const nonNegativeInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

function pairs(input: unknown): input is Pair[] {
  // The published percentages are sums of individually rounded TDCC levels.
  return Array.isArray(input) && input.length === 4 && input.every(pair =>
    Array.isArray(pair) && pair.length === 2 && typeof pair[0] === 'number' &&
    Number.isFinite(pair[0]) && pair[0] >= 0 && pair[0] <= 100.1 && nonNegativeInteger(pair[1]));
}

export function parseTdccHistory(payload: unknown, symbol: string): TdccWeek[] | null {
  const data = record(payload);
  const thresholds = record(data?.thresholdLots);
  if (data?.schemaVersion !== 1 || data.symbol !== symbol ||
      !matches(data.pairFields, ['ratio', 'holders']) ||
      !matches(thresholds?.gt, TDCC_THRESHOLDS.gt) || !matches(thresholds?.lte, TDCC_THRESHOLDS.lte) ||
      !Array.isArray(data.history) || data.history.length > 52) return null;

  const history: TdccWeek[] = [];
  for (const raw of data.history) {
    const row = record(raw);
    if (!row || typeof row.date !== 'string' || !validDate(row.date) ||
        !nonNegativeInteger(row.totalHolders) || !pairs(row.gt) || !pairs(row.lte) ||
        history.at(-1) && row.date <= history.at(-1)!.date) return null;
    history.push({date: row.date, totalHolders: row.totalHolders, gt: row.gt, lte: row.lte});
  }
  return history;
}

export function tdccValue(row: TdccWeek, group: 'gt' | 'lte', lots: number, metric: TdccMetric) {
  const index = (TDCC_THRESHOLDS[group] as readonly number[]).indexOf(lots);
  return row[group][index]?.[metric === 'ratio' ? 0 : 1] ?? null;
}

export function tdccWeekPrices(history: TdccWeek[], bars: PriceBar[]) {
  const byWeek = new Map<string, PriceBar[]>();
  for (const bar of bars) {
    if (bar.provisional || !validDate(bar.date) || !Number.isFinite(bar.close) || bar.close <= 0) continue;
    const week = isoWeek(bar.date);
    const prices = byWeek.get(week) ?? [];
    prices.push(bar);
    byWeek.set(week, prices);
  }
  return history.map(({date}) => {
    const bar = byWeek.get(isoWeek(date))?.reduce<PriceBar | null>((latest, candidate) =>
      candidate.date <= date && (!latest || candidate.date > latest.date) ? candidate : latest, null);
    return bar?.close ?? null;
  });
}

/** Carry forward the last weekly reading at the candle close. Intraday bars
 * before the report session closes still show the preceding weekly reading. */
export function tdccByCandle(history: TdccWeek[], bars: ChartBar[]) {
  let next = 0;
  return bars.map(bar => {
    const date = bar.tradeDate ?? bar.date;
    while (next < history.length) {
      const reportDate = history[next].date;
      if (reportDate > date || reportDate === date && (bar.provisional ||
          bar.endTime && !(Date.parse(bar.endTime) >= Date.parse(reportDate + 'T13:30:00+08:00')))) break;
      next++;
    }
    return history[next - 1] ?? null;
  });
}
