import { ETF_SOURCES, compareFullHoldings, parseFullHoldings, parseYuantaFullHoldings, yuantaDailyUrl, type EtfSymbol, type HoldingsSnapshot } from '@/lib/etf-holdings';
import { cathayUrl, parseCathayFullHoldings } from '@/lib/cathay-holdings';
import { fetchUniFullHoldings, fetchUniHistoricalPcf } from '@/lib/unipresident-holdings';
const cache = new Map<string, { at: number; data: unknown }>();
async function fetchYuanta(symbol: '0050' | '0056', date = ''): Promise<HoldingsSnapshot> {
  const source = yuantaDailyUrl(symbol, date);
  const response = await fetch(source, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw Error(`Yuanta HTTP ${response.status}`);
  return parseYuantaFullHoldings(await response.json(), symbol);
}
async function fetchCathay(date?: string): Promise<HoldingsSnapshot> {
  const opts = { cache: 'no-store' as const, signal: AbortSignal.timeout(15000) };
  const assetResponse = await fetch(cathayUrl('GetETFAssets', date), opts);
  if (!assetResponse.ok) throw Error(`Cathay assets HTTP ${assetResponse.status}`);
  const assets = await assetResponse.json();
  const latestDate = assets?.result?.preDate;
  if (assets?.returnCode !== '2000' || !/^\d{4}\/\d{2}\/\d{2}$/.test(latestDate)) throw Error('Cathay disclosure date unavailable');
  const date = latestDate.replaceAll('/', '-');
  const [stockResponse, excelResponse] = await Promise.all([
    fetch(cathayUrl('GetETFDetailStockList', date), opts),
    fetch(cathayUrl('DownloadETFWeightExcel', date), opts),
  ]);
  if (!stockResponse.ok || !excelResponse.ok) throw Error(`Cathay holdings HTTP ${stockResponse.status}; Excel HTTP ${excelResponse.status}`);
  if (!excelResponse.headers.get('content-type')?.includes('spreadsheetml.sheet')) throw Error('Cathay official Excel unavailable');
  return parseCathayFullHoldings(await stockResponse.json(), assets, Buffer.from(await excelResponse.arrayBuffer()));
}
async function previousCathay(current: HoldingsSnapshot): Promise<HoldingsSnapshot> {
  const start = Date.parse(`${current.disclosureDate}T00:00:00Z`);
  for (let days = 1; days <= 10; days++) {
    const candidate = new Date(start - days * 86400000);
    if (candidate.getUTCDay() === 0 || candidate.getUTCDay() === 6) continue;
    const date = candidate.toISOString().slice(0, 10);
    const snapshot = await fetchCathay(date);
    if (snapshot.disclosureDate < current.disclosureDate) return snapshot;
  }
  throw Error('No earlier complete official Cathay snapshot within ten calendar days');
}
async function previousUni(current: HoldingsSnapshot): Promise<HoldingsSnapshot> {
  const start = Date.parse(`${current.disclosureDate}T00:00:00Z`);
  for (let days = 0; days <= 10; days++) {
    const date = new Date(start - days * 86400000).toISOString().slice(0, 10);
    try {
      const snapshot = await fetchUniHistoricalPcf(date);
      if (snapshot.disclosureDate < current.disclosureDate) return snapshot;
    } catch (error) {
      // Nontrading announcement days can have no PCF. Do not accept partial PCF data.
      if (!/Missing official historical PCF|Official PCF announcement date or asset totals unavailable/.test(String(error))) throw error;
    }
  }
  throw Error('No earlier complete official Uni-President PCF within ten calendar days');
}
async function previousYuanta(symbol: '0050' | '0056', current: HoldingsSnapshot): Promise<HoldingsSnapshot> {
  const start = Date.parse(`${current.disclosureDate}T00:00:00Z`);
  for (let days = 1; days <= 10; days++) {
    const candidate = new Date(start - days * 86400000);
    if (candidate.getUTCDay() === 0 || candidate.getUTCDay() === 6) continue;
    const date = candidate.toISOString().slice(0, 10).replaceAll('-', '');
    try {
      const snapshot = await fetchYuanta(symbol, date);
      if (snapshot.disclosureDate < current.disclosureDate) return snapshot;
    } catch (error) {
      // On an unavailable trading date the issuer can return a basket but zero stock weights.
      if (!String(error).includes('Incomplete official full holdings: 0/')) throw error;
    }
  }
  throw Error('No earlier complete official Yuanta snapshot within ten calendar days');
}
export async function GET(req: Request) {
  const url = new URL(req.url);
  const requested = url.searchParams.get('symbol') ?? (url.searchParams.get('kind') === 'active' ? '00981A' : '0050');
  if (!Object.hasOwn(ETF_SOURCES, requested)) return Response.json({ error: 'Unknown ETF' }, { status: 400 });
  const symbol = requested as EtfSymbol, fund = ETF_SOURCES[symbol];
  const hit = cache.get(symbol);
  if (url.searchParams.get('refresh') !== '1' && hit && Date.now() - hit.at < 15 * 60_000) return Response.json(hit.data);
  if (!fund.holdings) return Response.json({ status: 'DATA_UNAVAILABLE', fund: { id: symbol, name: fund.name }, source: fund.basic, holdings: [], complete: false, reason: '完整持股來源尚未驗證' });
  try {
    const isYuanta = symbol === '0050' || symbol === '0056';
    const fetchedAt = new Date().toISOString();
    let snapshot: HoldingsSnapshot;
    if (isYuanta) snapshot = await fetchYuanta(symbol);
    else if (symbol === '00878') snapshot = await fetchCathay();
    else if (symbol === '00981A') snapshot = await fetchUniFullHoldings();
    else {
      const r = await fetch(fund.holdings, { cache: 'no-store', headers: { 'User-Agent': 'Mozilla/5.0 StockLens/1.0', 'Accept-Language': 'zh-TW,zh;q=0.9' }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw Error(`Upstream HTTP ${r.status}`);
      snapshot = parseFullHoldings(await r.text(), symbol, fetchedAt);
    }
    let previous: HoldingsSnapshot | null = null;
    if (isYuanta) {
      try { previous = await previousYuanta(symbol, snapshot); }
      catch (error) { console.error('Previous Yuanta full holdings unavailable', { symbol, error: String(error) }); }
    } else if (symbol === '00878') {
      try { previous = await previousCathay(snapshot); }
      catch (error) { console.error('Previous Cathay full holdings unavailable', { symbol, error: String(error) }); }
    } else if (symbol === '00981A') {
      try { previous = await previousUni(snapshot); }
      catch (error) { console.error('Previous Uni-President full holdings unavailable', { symbol, error: String(error) }); }
    }
    const weightChanges = previous ? compareFullHoldings(previous, snapshot) : null;
    const data = {
      status: 'READY', kind: fund.type === 'active' ? 'active' : 'passive',
      fund: { id: symbol, name: fund.name, issuer: fund.issuer, type: fund.type, source: fund.basic },
      holdings: snapshot.records, complete: true, disclosureDate: snapshot.disclosureDate,
      // Compatibility for the existing share-change ranking; full holdings are separately exposed.
      rows: snapshot.records.filter(r => r.shareChange !== null).map(r => ({ id: r.stockSymbol, name: r.stockName, shares: r.shares, weight: r.weight, delta: r.shareChange })),
      previousHoldings: previous?.records ?? null, weightChanges, changeStatus: weightChanges ? 'READY' : 'DATA_UNAVAILABLE',
      source: isYuanta ? yuantaDailyUrl(symbol, snapshot.disclosureDate.replaceAll('-', '')) : fund.holdings, fetchedAt,
      method: weightChanges ? `${fund.issuer}官方兩期完整股票持股比重相減；非實際買賣股數。` : '未取得兩期完整持股，不推算權重變化。',
    };
    cache.set(symbol, { at: Date.now(), data });
    return Response.json(data, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('ETF holdings request/parse failed', { symbol, source: fund.holdings, error: String(error) });
    return Response.json({ status: 'REQUEST_FAILED', error: 'ETF 持股資料暫時無法取得', complete: false, fund: { id: symbol, name: fund.name } }, { status: 502 });
  }
}
