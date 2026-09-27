import { inflateRawSync } from 'node:zlib';
import { ETF_SOURCES, type HoldingsSnapshot, type Holding } from './etf-holdings.ts';

const api = 'https://cwapi.cathaysite.com.tw/api/ETF/';
// The official /ETF/detail/ECN router removes its first character before calling the API.
const fundCode = ETF_SOURCES['00878'].basic.split('/').at(-1)?.slice(1);
if (fundCode !== 'CN') throw Error('Unrecognized Cathay ETF route identifier');

export function cathayUrl(endpoint: 'GetETFAssets' | 'GetETFDetailStockList' | 'DownloadETFWeightExcel', date?: string): string {
  const url = new URL(endpoint, api);
  url.searchParams.set('FundCode', fundCode);
  if (date) url.searchParams.set('SearchDate', date);
  return url.toString();
}

/** Only the two XML entries used by Cathay's stock weight export are read. */
function xlsxXml(bytes: Buffer, name: string): string {
  if (bytes.length > 2_000_000) throw Error('Oversized official Excel');
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (bytes.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw Error('Invalid official Excel ZIP directory');
  const count = bytes.readUInt16LE(eocd + 10);
  let position = bytes.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    if (bytes.readUInt32LE(position) !== 0x02014b50) throw Error('Invalid Excel entry');
    const method = bytes.readUInt16LE(position + 10);
    const compressed = bytes.readUInt32LE(position + 20);
    const uncompressed = bytes.readUInt32LE(position + 24);
    const pathLength = bytes.readUInt16LE(position + 28);
    const extraLength = bytes.readUInt16LE(position + 30);
    const commentLength = bytes.readUInt16LE(position + 32);
    const path = bytes.toString('utf8', position + 46, position + 46 + pathLength);
    if (path === name) {
      if (uncompressed > 2_000_000) throw Error('Oversized Excel XML');
      const local = bytes.readUInt32LE(position + 42);
      if (bytes.readUInt32LE(local) !== 0x04034b50) throw Error('Invalid Excel local entry');
      const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
      const content = bytes.subarray(start, start + compressed);
      const decoded = method === 8 ? inflateRawSync(content) : method === 0 ? content : null;
      if (!decoded || decoded.length !== uncompressed) throw Error('Invalid Excel compression');
      return decoded.toString('utf8');
    }
    position += 46 + pathLength + extraLength + commentLength;
  }
  throw Error(`Missing official Excel entry: ${name}`);
}

function xmlText(value: string): string {
  return value.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}
function decimal(value: string): number {
  if (!/^\d[\d,]*(?:\.\d+)?$/.test(value)) throw Error('Invalid official numeric field');
  return Number(value.replaceAll(',', ''));
}

export function parseCathayFullHoldings(stockPayload: unknown, assetPayload: unknown, workbook: Buffer, fetchedAt = new Date().toISOString()): HoldingsSnapshot {
  const stocks = stockPayload as { returnCode?: string; result?: Array<Record<string, unknown>> };
  const assets = assetPayload as { returnCode?: string; result?: { preDate?: string; fundNav?: string } };
  const date = assets?.result?.preDate?.match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
  if (stocks?.returnCode !== '2000' || !Array.isArray(stocks.result) || assets?.returnCode !== '2000' || !date || !assets.result?.fundNav) {
    throw Error('Missing official Cathay disclosure date or holdings');
  }
  const disclosureDate = `${date[1]}-${date[2]}-${date[3]}`;
  const shared = [...xlsxXml(workbook, 'xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)]
    .map(m => xmlText([...m[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(t => t[1]).join('')));
  const sheet = xlsxXml(workbook, 'xl/worksheets/sheet1.xml');
  const rows = [...sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map(match => {
    const cells: Record<string, string> = {};
    for (const cell of match[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
      const column = cell[1].match(/\br="([A-Z]+)\d+"/)?.[1];
      const value = cell[2].match(/<v>([^<]*)<\/v>/)?.[1];
      if (column && value !== undefined) cells[column] = /\bt="s"/.test(cell[1]) ? shared[Number(value)] : value;
    }
    return cells;
  });
  if (!rows[0]?.A?.includes('00878') || rows[1]?.A !== `${assets.result.preDate}基金持股權重`) throw Error('Excel fund or date disagrees with official API');
  const nav = rows.find(r => r.A === '基金淨資產價值')?.B;
  const stockAssets = rows.find(r => r.A === '股票' && r.B?.startsWith('NT$'))?.B;
  if (nav !== `NT$${assets.result.fundNav}` || !stockAssets) throw Error('Excel asset totals disagree with official API');
  const first = rows.findIndex(r => r.A === '股票代號' && r.B === '股票名稱' && r.C === '股數' && r.D === '持股權重');
  const end = rows.findIndex((r, i) => i > first && r.A === '期貨');
  if (first < 0 || end <= first + 1) throw Error('Missing complete official Excel stock section');
  const excelStocks = rows.slice(first + 1, end);
  const expectedCount = excelStocks.length;
  const source = cathayUrl('GetETFDetailStockList', disclosureDate);
  const records: Holding[] = stocks.result.map(row => {
    if (typeof row.stockCode !== 'string' || !/^\d{4,6}[A-Z]?$/.test(row.stockCode) || typeof row.stockName !== 'string' || !row.stockName ||
        typeof row.volumn !== 'string' || typeof row.weights !== 'string') throw Error('Invalid official Cathay stock row');
    const shares = decimal(row.volumn), weight = decimal(row.weights);
    if (!Number.isSafeInteger(shares) || weight < 0 || weight > 100) throw Error('Invalid official Cathay stock values');
    return { etfSymbol: '00878', stockSymbol: row.stockCode, stockName: row.stockName, shares, weight, disclosureDate, source, fetchedAt, shareChange: null };
  });
  const unique = new Set(records.map(r => r.stockSymbol));
  if (records.length !== expectedCount || unique.size !== expectedCount || new Set(excelStocks.map(r => r.A)).size !== expectedCount ||
      excelStocks.some((row, i) => row.A !== records[i].stockSymbol || row.B !== records[i].stockName || decimal(row.C) !== records[i].shares ||
        row.D !== `${records[i].weight.toFixed(2)}%`)) throw Error(`Incomplete official Cathay holdings: ${records.length}/${expectedCount}`);
  const totalWeight = records.reduce((sum, r) => sum + r.weight, 0);
  const assetRatio = decimal(stockAssets.slice(3)) / decimal(assets.result.fundNav) * 100;
  if (Math.abs(totalWeight - assetRatio) > 0.05 + expectedCount * 0.005) throw Error('Cathay weights disagree with official stock assets');
  return { etfSymbol: '00878', disclosureDate, complete: true, expectedCount, records };
}
