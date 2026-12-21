import {validDate} from './data-integrity';

export const TDCC_SCREEN_PENDING = '集保資料累積中（需至少 2 週）';
export type TdccDeltas = readonly [largeHolderDelta: number, retailDelta: number];
export type TdccScreenSummary = {date: string; previousDate: string; records: Record<string, TdccDeltas>};

const weekStart = (value: string) => {
 const date = new Date(value);
 return date.getTime() - ((date.getUTCDay() + 6) % 7) * 86_400_000;
};

export function parseTdccScreenSummary(value: unknown): TdccScreenSummary | null {
 if (!value || typeof value !== 'object') return null;
 const {schemaVersion, date, previousDate, thresholdLots, records} = value as {
  schemaVersion?: unknown; date?: unknown; previousDate?: unknown;
  thresholdLots?: {gt?: unknown; lte?: unknown}; records?: unknown;
 };
 if (schemaVersion !== 1 || typeof date !== 'string' || typeof previousDate !== 'string' ||
     !validDate(date) || !validDate(previousDate) || weekStart(date) - weekStart(previousDate) !== 604_800_000 ||
     thresholdLots?.gt !== 1000 || thresholdLots.lte !== 400 ||
     !records || typeof records !== 'object' || Array.isArray(records)) return null;
 const entries = Object.entries(records);
 if (!entries.length || entries.length > 5000) return null;
 const valid: TdccScreenSummary['records'] = {};
 for (const [symbol, pair] of entries) {
  if (/^[1-9][0-9]{3}$/.test(symbol) && Array.isArray(pair) && pair.length === 2 &&
      pair.every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 100.1)) {
   valid[symbol] = [pair[0], pair[1]];
  }
 }
 return Object.keys(valid).length ? {date, previousDate, records: valid} : null;
}
