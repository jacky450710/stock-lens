import { inflateRawSync } from 'node:zlib';
import { ETF_SOURCES, type Holding, type HoldingsSnapshot } from './etf-holdings.ts';

const fundCode = '49YTW'; // DataFund.sFundCode on the official 00981A page.
const base = 'https://www.ezmoney.com.tw';
export const uniPageUrl = `${base}/ETF/Fund/Info?fundCode=${fundCode}`;
export const uniExcelUrl = `${base}/ETF/Fund/AssetExcelNPOI?fundCode=${fundCode}`;

/** The issuer's first response redirects to the same URL while setting a session cookie. */
async function officialRequest(url: string, init: RequestInit = {}): Promise<Response> {
  let cookie = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(url, { ...init, redirect: 'manual', cache: 'no-store',
      headers: { ...init.headers, ...(cookie ? { Cookie: cookie } : {}) }, signal: AbortSignal.timeout(18000) });
    if (response.status === 200) return response;
    const location = response.headers.get('location');
    const setCookie = response.headers.get('set-cookie')?.split(';')[0] ?? '';
    if (attempt === 0 && (response.status === 302 || response.status === 307) && location === url && /^__nxquid=[^;]+$/.test(setCookie)) {
      cookie = setCookie;
      continue;
    }
    throw Error(`Uni-President official HTTP ${response.status}`);
  }
  throw Error('Uni-President official redirect did not resolve');
}
const officialGet = (url: string) => officialRequest(url);

export async function fetchUniFullHoldings(): Promise<HoldingsSnapshot> {
  const [page, excel] = await Promise.all([officialGet(uniPageUrl), officialGet(uniExcelUrl)]);
  if (!excel.headers.get('content-type')?.includes('spreadsheetml.sheet')) throw Error('Official Uni-President Excel missing');
  return parseUniFullHoldings(await page.text(), Buffer.from(await excel.arrayBuffer()));
}

/** PCF posting day is the day after the underlying stock holdings trade date. */
export function uniPcfExcelUrl(announcementDate: string): string {
  const rocDate = `${Number(announcementDate.slice(0, 4)) - 1911}/${announcementDate.slice(5, 7)}/${announcementDate.slice(8, 10)}`;
  const url = new URL('/ETF/Transaction/PCFExcelNPOI', base);
  url.search = new URLSearchParams({ fundCode, date: rocDate, specificDate: 'true' }).toString();
  return url.toString();
}
export async function fetchUniHistoricalPcf(announcementDate: string): Promise<HoldingsSnapshot> {
  const rocDate = `${Number(announcementDate.slice(0, 4)) - 1911}/${announcementDate.slice(5, 7)}/${announcementDate.slice(8, 10)}`;
  const [response, excel] = await Promise.all([
    officialRequest(`${base}/ETF/Transaction/GetPCF`, { method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ fundCode, date: rocDate, specificDate: true }) }),
    officialGet(uniPcfExcelUrl(announcementDate)),
  ]);
  if (!excel.headers.get('content-type')?.includes('spreadsheetml.sheet')) throw Error('Official historical PCF Excel missing');
  return parseUniHistoricalPcf(await response.json(), Buffer.from(await excel.arrayBuffer()), announcementDate);
}

function decodeEntities(value: string): string {
  return value.replace(/&quot;/g, '"').replace(/&#39;|&#x27;/gi, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
function embedded(html: string, id: 'DataFund' | 'DataAsset'): any {
  const tag = html.match(new RegExp(`<[^>]*\\bid="${id}"[^>]*>`, 'i'))?.[0];
  const raw = tag?.match(/\bdata-content="([^"]*)"/i)?.[1];
  if (!raw) throw Error(`Missing official ${id}`);
  return JSON.parse(decodeEntities(decodeEntities(raw)));
}

/** Read only the two XLSX XML entries needed for the official Excel stock section. */
function zipXml(bytes: Buffer, name: string): string {
  if (bytes.length > 2_000_000) throw Error('Oversized official Excel');
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (bytes.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw Error('Invalid official Excel directory');
  let offset = bytes.readUInt32LE(end + 16);
  for (let i = 0; i < bytes.readUInt16LE(end + 10); i++) {
    if (bytes.readUInt32LE(offset) !== 0x02014b50) throw Error('Invalid Excel entry');
    const method = bytes.readUInt16LE(offset + 10);
    const compressed = bytes.readUInt32LE(offset + 20);
    const uncompressed = bytes.readUInt32LE(offset + 24);
    const filenameLength = bytes.readUInt16LE(offset + 28);
    const filename = bytes.toString('utf8', offset + 46, offset + 46 + filenameLength);
    if (filename === name) {
      if (uncompressed > 2_000_000) throw Error('Oversized Excel XML');
      const local = bytes.readUInt32LE(offset + 42);
      if (bytes.readUInt32LE(local) !== 0x04034b50) throw Error('Invalid Excel local entry');
      const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
      const compressedBytes = bytes.subarray(start, start + compressed);
      const data = method === 8 ? inflateRawSync(compressedBytes) : method === 0 ? compressedBytes : null;
      if (!data || data.length !== uncompressed) throw Error('Invalid Excel compression');
      return data.toString('utf8');
    }
    offset += 46 + filenameLength + bytes.readUInt16LE(offset + 30) + bytes.readUInt16LE(offset + 32);
  }
  throw Error(`Missing official Excel ${name}`);
}
function excelRows(bytes: Buffer): Record<string, string>[] {
  const shared = [...zipXml(bytes, 'xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)]
    .map(m => decodeEntities([...m[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(t => t[1]).join('')));
  return [...zipXml(bytes, 'xl/worksheets/sheet1.xml').matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map(row => {
    const cells: Record<string, string> = {};
    for (const cell of row[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
      const column = cell[1].match(/\br="([A-Z]+)\d+"/)?.[1];
      const value = cell[2].match(/<v>([^<]*)<\/v>/)?.[1];
      if (column && value !== undefined) cells[column] = /\bt="s"/.test(cell[1]) ? shared[Number(value)] : value;
    }
    return cells;
  });
}
function number(value: string): number {
  if (!/^\d[\d,]*(?:\.\d+)?$/.test(value)) throw Error('Invalid official numeric value');
  return Number(value.replaceAll(',', ''));
}

export function parseUniFullHoldings(html: string, excel: Buffer, fetchedAt = new Date().toISOString()): HoldingsSnapshot {
  const fund = embedded(html, 'DataFund');
  const assets = embedded(html, 'DataAsset') as Array<Record<string, any>>;
  if (fund?.sFundCode !== fundCode || fund?.sStockNo?.trim() !== '00981A' || !Array.isArray(assets)) throw Error('Incorrect official Uni-President fund');
  const stock = assets.find(a => a.AssetCode === 'ST');
  const nav = assets.find(a => a.AssetCode === 'NAV');
  const date = stock?.EditDate?.match(/^(\d{4})-(\d{2})-(\d{2})T/);
  if (!date || stock.FundCode !== fundCode || nav?.FundCode !== fundCode || !Array.isArray(stock.Details) ||
      !Number.isFinite(stock.Value) || stock.Value <= 0 || !Number.isFinite(nav.Value) || nav.Value <= 0 ||
      nav.EditDate?.slice(0, 10) !== stock.EditDate.slice(0, 10)) throw Error('Missing official Uni-President full holdings metadata');
  const disclosureDate = `${date[1]}-${date[2]}-${date[3]}`;
  const rows = excelRows(excel);
  const roc = String(Number(date[1]) - 1911).padStart(3, '0');
  if (rows[0]?.A !== `資料日期：${roc}/${date[2]}/${date[3]}` ||
      rows.find(r => r.A === '淨資產')?.B !== `NTD ${nav.Value.toLocaleString('en-US')}` ||
      rows.find(r => r.A === '股票' && r.B?.startsWith('NTD '))?.B !== `NTD ${stock.Value.toLocaleString('en-US')}`) {
    throw Error('Official Excel date or asset totals disagree with embedded holdings');
  }
  const first = rows.findIndex(r => r.A === '股票代號' && r.B === '股票名稱' && r.C === '股數' && r.D === '持股權重');
  if (first < 0) throw Error('Missing official Excel stock section');
  const excelStocks = rows.slice(first + 1);
  const expectedCount = excelStocks.length;
  if (!expectedCount || excelStocks.some(r => !r.A || !r.B || !r.C || !r.D)) throw Error('Incomplete official Excel stock section');
  const records: Holding[] = stock.Details.map((row: any) => {
    if (row?.FundCode !== fundCode || row.AssetCode !== 'ST' || row.TranDate?.slice(0, 10) !== disclosureDate ||
        typeof row.DetailCode !== 'string' || !/^\d{4,6}[A-Z]?$/.test(row.DetailCode) ||
        typeof row.DetailName !== 'string' || !row.DetailName || !Number.isSafeInteger(row.Share) || row.Share < 0 ||
        !Number.isFinite(row.NavRate) || row.NavRate < 0 || row.NavRate > 100 || !Number.isFinite(row.Amount) || row.Amount < 0) {
      throw Error('Invalid official Uni-President stock row');
    }
    return { etfSymbol: '00981A', stockSymbol: row.DetailCode, stockName: row.DetailName,
      shares: row.Share, weight: row.NavRate, disclosureDate, source: uniPageUrl, fetchedAt, shareChange: null };
  });
  const unique = new Set(records.map(r => r.stockSymbol));
  if (records.length !== expectedCount || unique.size !== expectedCount ||
      new Set(excelStocks.map(r => r.A)).size !== expectedCount ||
      excelStocks.some((row, i) => row.A !== records[i].stockSymbol || row.B !== records[i].stockName ||
        number(row.C) !== records[i].shares || number(row.D.slice(0, -1)) !== records[i].weight)) {
    throw Error(`Incomplete official Uni-President holdings: ${records.length}/${expectedCount}`);
  }
  const amountTotal = stock.Details.reduce((sum: number, row: any) => sum + row.Amount, 0);
  const weightTotal = records.reduce((sum, row) => sum + row.weight, 0);
  const assetRatio = 100 * stock.Value / nav.Value;
  if (Math.abs(amountTotal - stock.Value) > 0.01 || Math.abs(weightTotal - assetRatio) > 0.05 + expectedCount * 0.005) {
    throw Error('Uni-President holdings disagree with official stock assets');
  }
  return { etfSymbol: '00981A', disclosureDate, complete: true, expectedCount, records };
}

function pcfDate(value: unknown): string {
  if (typeof value !== 'string' || !/^\/Date\(\d+\)\/$/.test(value)) throw Error('Invalid official PCF date');
  // The issuer encodes Taiwan local midnight as UTC 16:00 of the prior day.
  return new Date(Number(value.slice(6, -2)) + 8 * 3600000).toISOString().slice(0, 10);
}

export function parseUniHistoricalPcf(payload: unknown, excel: Buffer, announcementDate: string, fetchedAt = new Date().toISOString()): HoldingsSnapshot {
  const data = payload as { fund?: Record<string, any>; pcf?: Array<Record<string, any>>; asset?: Array<Record<string, any>> };
  if (data?.fund?.sFundCode !== fundCode || data.fund.sStockNo?.trim() !== '00981A' ||
      !Array.isArray(data.pcf) || !Array.isArray(data.asset)) throw Error('Missing official historical PCF');
  const nav = data.pcf.find(row => row.PCFCode === 'NAV');
  const stock = data.asset.find(row => row.AssetCode === 'ST');
  if (!nav || !stock || !Number.isFinite(nav.Amount) || nav.Amount <= 0 || !Number.isFinite(stock.Value) ||
      stock.Value <= 0 || !Array.isArray(stock.Details) || pcfDate(nav.PostDate) !== announcementDate) {
    throw Error('Official PCF announcement date or asset totals unavailable');
  }
  const disclosureDate = pcfDate(nav.TranDate);
  if (disclosureDate >= announcementDate || stock.FundCode !== fundCode) throw Error('Official PCF trade date unavailable');
  const rows = excelRows(excel);
  const rocDate = `${Number(announcementDate.slice(0, 4)) - 1911}/${announcementDate.slice(5, 7)}/${announcementDate.slice(8, 10)}`;
  if (rows[0]?.A !== `${data.fund.sFundName}${rocDate} 申購買回清單公告` ||
      rows.find(row => row.A?.trim() === '基金淨資產價值(元)')?.B !== `NTD ${nav.Amount.toLocaleString('en-US')}`) {
    throw Error('Official historical PCF Excel date or NAV mismatch');
  }
  const first = rows.findIndex(row => row.A === '股票代號' && row.B === '股票名稱' && row.C === '股數' && row.D === '持股權重');
  if (first < 0) throw Error('Missing historical PCF Excel stock section');
  const excelStocks = rows.slice(first + 1);
  const expectedCount = excelStocks.length;
  if (!expectedCount || excelStocks.some(row => !row.A || !row.B || !row.C || !row.D)) throw Error('Incomplete historical PCF Excel');
  const source = `${base}/ETF/Transaction/PCF`;
  const records: Holding[] = stock.Details.map((row: any) => {
    if (row?.FundCode !== fundCode || row.AssetCode !== 'ST' || pcfDate(row.TranDate) !== disclosureDate ||
        typeof row.DetailCode !== 'string' || !/^\d{4,6}[A-Z]?$/.test(row.DetailCode) ||
        typeof row.DetailName !== 'string' || !row.DetailName || !Number.isSafeInteger(row.Share) || row.Share < 0 ||
        !Number.isFinite(row.NavRate) || row.NavRate < 0 || row.NavRate > 100 || !Number.isFinite(row.Amount) || row.Amount < 0) {
      throw Error('Invalid historical PCF stock row');
    }
    return { etfSymbol: '00981A', stockSymbol: row.DetailCode, stockName: row.DetailName,
      shares: row.Share, weight: row.NavRate, disclosureDate, source, fetchedAt, shareChange: null };
  });
  if (records.length !== expectedCount || new Set(records.map(row => row.stockSymbol)).size !== expectedCount ||
      new Set(excelStocks.map(row => row.A)).size !== expectedCount ||
      excelStocks.some((row, i) => row.A !== records[i].stockSymbol || row.B !== records[i].stockName ||
        number(row.C) !== records[i].shares || number(row.D.slice(0, -1)) !== records[i].weight)) {
    throw Error(`Incomplete historical PCF holdings: ${records.length}/${expectedCount}`);
  }
  const amountTotal = stock.Details.reduce((sum: number, row: any) => sum + row.Amount, 0);
  const weightTotal = records.reduce((sum, row) => sum + row.weight, 0);
  if (Math.abs(amountTotal - stock.Value) > 0.01 ||
      Math.abs(weightTotal - 100 * stock.Value / nav.Amount) > 0.05 + expectedCount * 0.005) {
    throw Error('Historical PCF holdings disagree with official assets');
  }
  return { etfSymbol: '00981A', disclosureDate, complete: true, expectedCount, records };
}
