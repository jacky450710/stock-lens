import { ETF_SOURCES, parseFullHoldings, type EtfSymbol } from '@/lib/etf-holdings';
const cache = new Map<string, { at: number; data: unknown }>();
export async function GET(req: Request) {
  const url = new URL(req.url);
  const requested = url.searchParams.get('symbol') ?? (url.searchParams.get('kind') === 'active' ? '00981A' : '0050');
  if (!Object.hasOwn(ETF_SOURCES, requested)) return Response.json({ error: 'Unknown ETF' }, { status: 400 });
  const symbol = requested as EtfSymbol, fund = ETF_SOURCES[symbol];
  const hit = cache.get(symbol);
  if (url.searchParams.get('refresh') !== '1' && hit && Date.now() - hit.at < 15 * 60_000) return Response.json(hit.data);
  if (!fund.holdings) return Response.json({ status: 'DATA_UNAVAILABLE', fund: { id: symbol, name: fund.name }, source: fund.basic, holdings: [], complete: false, reason: '完整持股來源尚未驗證' });
  try {
    const r = await fetch(fund.holdings, { cache: 'no-store', headers: { 'User-Agent': 'Mozilla/5.0 StockLens/1.0', 'Accept-Language': 'zh-TW,zh;q=0.9' }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw Error(`Upstream HTTP ${r.status}`);
    const fetchedAt = new Date().toISOString(), snapshot = parseFullHoldings(await r.text(), symbol, fetchedAt);
    const data = {
      status: 'READY', kind: fund.type === 'active' ? 'active' : 'passive',
      fund: { id: symbol, name: fund.name, issuer: fund.issuer, type: fund.type, source: fund.basic },
      holdings: snapshot.records, complete: true, disclosureDate: snapshot.disclosureDate,
      // Compatibility for the existing share-change ranking; full holdings are separately exposed.
      rows: snapshot.records.filter(r => r.shareChange !== null).map(r => ({ id: r.stockSymbol, name: r.stockName, shares: r.shares, weight: r.weight, delta: r.shareChange })),
      previousHoldings: null, weightChanges: null, changeStatus: 'DATA_UNAVAILABLE',
      source: fund.holdings, fetchedAt,
      method: '完整持股與來源公布股數增減分開提供；未取得兩期完整持股，不推算權重變化。',
    };
    cache.set(symbol, { at: Date.now(), data });
    return Response.json(data, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('ETF holdings request/parse failed', { symbol, source: fund.holdings, error: String(error) });
    return Response.json({ status: 'REQUEST_FAILED', error: 'ETF 持股資料暫時無法取得', complete: false, fund: { id: symbol, name: fund.name } }, { status: 502 });
  }
}
