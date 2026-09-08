import { InstitutionalFlow } from './types';

const n = (value: unknown): number | null => {
  if (value === null || value === undefined) return null;
  const parsed = Number(String(value).replace(/,/g, '').trim());
  return Number.isFinite(parsed) ? parsed : null;
};

const toLots = (shares: number | null) => shares === null ? null : shares / 1000;
const findField = (fields: string[], required: string[], excluded: string[] = []) =>
  fields.findIndex((field) => required.every((token) => field.includes(token)) && excluded.every((token) => !field.includes(token)));

export async function fetchTwseInstitutional(symbol: string, date?: string): Promise<InstitutionalFlow | null> {
  const qs = new URLSearchParams({ response: 'json', selectType: 'ALLBUT0999' });
  if (date) qs.set('date', date.replace(/-/g, ''));
  const url = `https://www.twse.com.tw/rwd/zh/fund/T86?${qs.toString()}`;
  const res = await fetch(url, { cache: 'no-store', headers: { 'User-Agent': 'StockLens/1.0' } });
  if (!res.ok) throw new Error(`TWSE HTTP ${res.status}`);

  const json = await res.json();
  const fields: string[] = json.fields ?? [];
  const rows: unknown[][] = json.data ?? [];
  const row = rows.find((r) => String(r?.[0]).trim() === symbol);
  if (!row) return null;

  const foreignIdx = findField(fields, ['外陸資', '買賣超股數'], ['自營商']);
  const trustIdx = findField(fields, ['投信', '買賣超股數']);
  const dealerIdx = findField(fields, ['自營商買賣超股數'], ['自行買賣', '避險']);
  const dealerSelfIdx = findField(fields, ['自營商', '自行買賣', '買賣超股數']);
  const dealerHedgeIdx = findField(fields, ['自營商', '避險', '買賣超股數']);
  const totalIdx = findField(fields, ['三大法人', '買賣超股數']);

  const foreign = n(row[foreignIdx]);
  const trust = n(row[trustIdx]);
  const dealerSelf = n(row[dealerSelfIdx]);
  const dealerHedge = n(row[dealerHedgeIdx]);
  const dealer = n(row[dealerIdx]) ?? ((dealerSelf ?? 0) + (dealerHedge ?? 0));
  const total = n(row[totalIdx]) ?? ((foreign ?? 0) + (trust ?? 0) + dealer);

  return {
    date: String(json.date ?? date ?? ''),
    foreignNet: toLots(foreign),
    trustNet: toLots(trust),
    dealerSelfNet: toLots(dealerSelf),
    dealerHedgeNet: toLots(dealerHedge),
    dealerNet: toLots(dealer),
    institutionalTotal: toLots(total),
    source: 'TWSE',
    fetchedAt: new Date().toISOString(),
    status: 'ok'
  };
}

export async function fetchInstitutionalWithFallback(symbol: string, market: 'TWSE' | 'TPEx'): Promise<InstitutionalFlow | null> {
  if (market === 'TWSE') {
    for (let back = 0; back < 7; back++) {
      const d = new Date();
      d.setDate(d.getDate() - back);
      const ymd = d.toISOString().slice(0, 10).replace(/-/g, '');
      try {
        const hit = await fetchTwseInstitutional(symbol, ymd);
        if (hit) return { ...hit, status: back === 0 ? 'ok' : 'stale' };
      } catch {
        // Weekends, holidays and temporary source errors fall through to the prior date.
      }
    }
    return null;
  }

  // TPEx adapter uses the same return contract. Until its public endpoint is verified,
  // never substitute fabricated values; the API exposes an unavailable status instead.
  return null;
}
