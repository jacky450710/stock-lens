/** Source mapping is explicit: a changes feed is never a full holdings source. */
export const ETF_SOURCES = {
  '0050': { name: '元大台灣50', issuer: '元大投信', type: 'passive', basic: 'https://www.yuantaetfs.com/product/detail/0050/ratio', holdings: 'https://etfapi.yuantaetfs.com/ectranslation/api/bridge', adapter: 'yuanta-full', previous: 'ndate', changes: null },
  '0056': { name: '元大高股息', issuer: '元大投信', type: 'passive', basic: 'https://www.yuantaetfs.com/product/detail/0056/ratio', holdings: 'https://etfapi.yuantaetfs.com/ectranslation/api/bridge', adapter: 'yuanta-full', previous: 'ndate', changes: null },
  '00878': { name: '國泰永續高股息', issuer: '國泰投信', type: 'passive', basic: 'https://www.cathaysite.com.tw/ETF/detail/ECN', holdings: 'https://cwapi.cathaysite.com.tw/api/ETF/GetETFDetailStockList', adapter: 'cathay-full', previous: null, changes: null },
  '00981A': { name: '主動統一台股增長', issuer: '統一投信', type: 'active', basic: 'https://www.ezmoney.com.tw/ETF/Fund/Info?fundCode=49YTW', holdings: 'https://www.ezmoney.com.tw/ETF/Fund/Info?fundCode=49YTW', adapter: 'unipresident-full', previous: null, changes: 'https://www.jojoradar.com/00981A/diff' },
} as const;
export type EtfSymbol = keyof typeof ETF_SOURCES;
export type Holding = { etfSymbol: string; stockSymbol: string; stockName: string; weight: number; shares: number | null; disclosureDate: string; source: string; fetchedAt: string; shareChange: number | null };
export type HoldingsSnapshot = { etfSymbol: string; disclosureDate: string; complete: true; expectedCount: number; records: Holding[] };
export function yuantaDailyUrl(symbol: '0050' | '0056', ndate = ''): string {
  const url = new URL(ETF_SOURCES[symbol].holdings);
  url.search = new URLSearchParams({
    APIType: 'ETFAPI', CompanyName: 'YUANTAFUNDS', PageName: `/tradeInfo/pcf/${symbol}`,
    DeviceId: 'null', FuncId: 'PCF/Daily', AppName: 'ETF', Device: '3', Platform: 'ETF',
    ticker: symbol, ndate,
  }).toString();
  return url.toString();
}
/** Validates the entire issuer array against its independent in-kind basket and asset total. */
export function parseYuantaFullHoldings(payload: unknown, symbol: '0050' | '0056', fetchedAt = new Date().toISOString()): HoldingsSnapshot {
  const data = payload as Record<string, any>;
  const date = data?.PCF?.trandate;
  const stocks = data?.FundWeights?.StockWeights;
  const basket = data?.InKind?.FundComposition;
  const summary = data?.FundWeights?.Summary;
  if (data?.PCF?.markcd !== symbol || !/^\d{8}$/.test(date) || !Array.isArray(stocks) || !Array.isArray(basket) ||
      !Number.isFinite(summary?.stkvalues) || !Number.isFinite(summary?.fundsize) || summary.fundsize <= 0) {
    throw Error('Missing official full holdings metadata');
  }
  const basketSymbols = basket.map((row: any) => row?.stkcd);
  const expectedCount = basketSymbols.length;
  if (!expectedCount || new Set(basketSymbols).size !== expectedCount) throw Error('Invalid in-kind stock count');
  const disclosureDate = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}`;
  const source = yuantaDailyUrl(symbol, date);
  const records: Holding[] = stocks.map((row: any) => {
    if (!/^\d{4,6}[A-Z]?$/.test(row?.code) || !row?.name || !Number.isFinite(row?.qty) || row.qty < 0 ||
        !Number.isFinite(row?.weights) || row.weights < 0 || row.weights > 100) throw Error('Invalid official stock row');
    return { etfSymbol: symbol, stockSymbol: row.code, stockName: row.name, shares: row.qty,
      weight: row.weights, disclosureDate, source, fetchedAt, shareChange: null };
  });
  const unique = new Set(records.map(row => row.stockSymbol));
  if (records.length !== expectedCount || unique.size !== expectedCount || basketSymbols.some((id: string) => !unique.has(id))) {
    throw Error(`Incomplete official full holdings: ${records.length}/${expectedCount}`);
  }
  const weightTotal = records.reduce((sum, row) => sum + row.weight, 0);
  const assetPercent = 100 * summary.stkvalues / summary.fundsize;
  // Issuer weights are rounded to two decimals; allow at most 0.005pp per row plus 0.05pp.
  if (Math.abs(weightTotal - assetPercent) > 0.05 + expectedCount * 0.005) throw Error('Stock weights disagree with official asset total');
  return { etfSymbol: symbol, disclosureDate, complete: true, expectedCount, records };
}
const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
function numeric(s: string | undefined): number | null {
  if (s === undefined || !/^[+−-]?\d[\d,]*(?:\.\d+)?$/.test(s.trim())) return null;
  const n = Number(s.replaceAll(',', '').replace('−', '-'));
  return Number.isFinite(n) ? n : null;
}
export function parseFullHoldings(html: string, symbol: EtfSymbol, fetchedAt = new Date().toISOString()): HoldingsSnapshot {
  const source = ETF_SOURCES[symbol].holdings;
  if (!source) throw Error('Full holdings source not verified');
  const plain = html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  const date = plain.match(/成分股資料基準日[：:]\s*(\d{4}-\d{2}-\d{2})/)?.[1];
  const expected = Number(plain.match(/成分股[（(]\s*(\d+)\s*檔[）)]/)?.[1]);
  if (!date || !Number.isInteger(expected) || expected <= 0) throw Error('Missing full holdings date or count');
  const bySymbol = new Map<string, Holding>();
  for (const match of html.matchAll(/<tr\b[^>]*>/gi)) {
    const attrs = Object.fromEntries([...match[0].matchAll(/\b(data-[\w-]+)="([^"]*)"/g)].map(m => [m[1], decode(m[2])]));
    const id = attrs['data-id'];
    if (!id) continue;
    if (!/^\d{4,6}[A-Z]?$/.test(id)) throw Error('Invalid stock symbol');
    const weight = numeric(attrs['data-weight-fmt']), shares = numeric(attrs['data-shares']);
    if (!attrs['data-name'] || weight === null || weight < 0 || weight > 100 || shares === null || shares < 0) throw Error('Invalid holdings row');
    const row: Holding = { etfSymbol: symbol, stockSymbol: id, stockName: attrs['data-name'], weight, shares, disclosureDate: date, source, fetchedAt, shareChange: numeric(attrs['data-delta']) };
    const previous = bySymbol.get(id);
    if (previous && JSON.stringify(previous) !== JSON.stringify(row)) throw Error('Conflicting duplicate holding');
    bySymbol.set(id, row);
  }
  const records = [...bySymbol.values()];
  if (records.length !== expected) throw Error(`Incomplete full holdings: ${records.length}/${expected}`);
  if (records.reduce((sum, row) => sum + row.weight, 0) > 101) throw Error('Invalid weight total');
  return { etfSymbol: symbol, disclosureDate: date, complete: true, expectedCount: expected, records };
}
export function compareFullHoldings(previous: HoldingsSnapshot, current: HoldingsSnapshot) {
  if (!previous.complete || !current.complete || previous.etfSymbol !== current.etfSymbol || previous.disclosureDate >= current.disclosureDate) throw Error('Two distinct full snapshots required');
  for (const snapshot of [previous, current]) {
    if (!Number.isInteger(snapshot.expectedCount) || snapshot.expectedCount <= 0 || snapshot.records.length !== snapshot.expectedCount ||
      new Set(snapshot.records.map(r => r.stockSymbol)).size !== snapshot.expectedCount ||
      snapshot.records.some(r => !Number.isFinite(r.weight) || r.weight < 0 || r.weight > 100)) {
      throw Error('Incomplete full holdings snapshot');
    }
  }
  const before = new Map(previous.records.map(r => [r.stockSymbol, r]));
  const after = new Map(current.records.map(r => [r.stockSymbol, r]));
  return [...new Set([...before.keys(), ...after.keys()])].map(stockSymbol => {
    // Absence may mean zero only because both source snapshots are verified complete.
    const previousWeight = before.get(stockSymbol)?.weight ?? 0;
    const currentWeight = after.get(stockSymbol)?.weight ?? 0;
    const weightChange = Math.round((currentWeight - previousWeight) * 1e8) / 1e8;
    const changeType = !before.has(stockSymbol) ? 'new' : !after.has(stockSymbol) ? 'removed' : weightChange > 0 ? 'added' : weightChange < 0 ? 'reduced' : 'unchanged';
    return { stockSymbol, previousWeight, currentWeight, weightChange, changeType };
  });
}
