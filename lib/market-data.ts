import { InstitutionalFlow } from './types';

const n = (value: unknown): number | null => {
  if (value === null || value === undefined) return null;
  const parsed = Number(String(value).replace(/,/g, '').trim());
  return Number.isFinite(parsed) ? parsed : null;
};

const toLots = (shares: number | null) => shares === null ? null : shares / 1000;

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

  const idx = (name: string) => fields.findIndex((f) => f.includes(name));
  const foreign = n(row[idx('外陸資買賣超股數')]);
  const trust = n(row[idx('投信買賣超股數')]);
  const dealer = n(row[idx('自營商買賣超股數')]);
  const dealerSelf = n(row[idx('自行買賣')]);
  const hedgeCandidates = fields.map((f, i) => ({ f, i })).filter(x => x.f.includes('避險') && x.f.includes('買賣超'));
  const dealerHedge = hedgeCandidates.length ? n(row[hedgeCandidates[0].i]) : null;
  const total = n(row[idx('三大法人買賣超股數')]);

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
        // Try the previous calendar day; weekends/holidays are expected.
      }
    }
    return null;
  }

  // TPEx adapter is kept behind the same contract. We intentionally do not fabricate data
  // when the public endpoint cannot be verified; the UI will show source/status explicitly.
  return null;
}
