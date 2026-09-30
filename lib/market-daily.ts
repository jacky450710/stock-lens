import { marketNumber, normalizeTradeDate } from "@/lib/canonical-market";

export type ParsedDailyMarket = {
  symbol: string;
  name: string;
  tradeDate: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  previousClose: number | null;
  change: number | null;
  changePercent: number | null;
  volume: number | null;
  turnoverValue: number | null;
  source: string;
  raw: Record<string, unknown>;
};

const text = (value: unknown) =>
  String(value ?? "")
    .replace(/<[^>]*>/g, "")
    .replaceAll("&nbsp;", " ")
    .trim();
const findIndex = (fields: string[], names: string[]) =>
  fields.findIndex((field) => names.some((name) => text(field) === name));
const pct = (close: number | null, previous: number | null) =>
  close !== null && previous !== null && previous > 0
    ? ((close - previous) / previous) * 100
    : null;

function signedChange(signRaw: unknown, changeRaw: unknown) {
  const magnitude = marketNumber(text(changeRaw));
  if (magnitude === null) return null;
  const sign = text(signRaw);
  if (sign.includes("-") || sign.includes("－") || sign.includes("−"))
    return -Math.abs(magnitude);
  if (sign.includes("+") || sign.includes("＋")) return Math.abs(magnitude);
  return magnitude;
}

export function parseTwseMiIndex(
  payload: any,
  requestedDate: string,
): ParsedDailyMarket[] {
  const tables = Array.isArray(payload?.tables) ? payload.tables : [];
  const candidates = [
    ...tables,
    { fields: payload?.fields9, data: payload?.data9 },
  ];
  const table = candidates.find((candidate) => {
    const fields = Array.isArray(candidate?.fields) ? candidate.fields : [];
    return (
      findIndex(fields, ["證券代號"]) >= 0 &&
      findIndex(fields, ["收盤價"]) >= 0 &&
      findIndex(fields, ["成交金額"]) >= 0
    );
  });
  if (!table) return [];
  const fields: string[] = table.fields.map(text);
  const at = (...names: string[]) => findIndex(fields, names);
  const indexes = {
    symbol: at("證券代號"),
    name: at("證券名稱"),
    volume: at("成交股數"),
    turnover: at("成交金額"),
    open: at("開盤價"),
    high: at("最高價"),
    low: at("最低價"),
    close: at("收盤價"),
    sign: at("漲跌(+/-)", "漲跌(+／-)", "漲跌"),
    change: at("漲跌價差"),
  };
  if (
    [indexes.symbol, indexes.volume, indexes.turnover, indexes.close, indexes.change].some(
      (index) => index < 0,
    )
  )
    return [];
  const tradeDate = normalizeTradeDate(requestedDate);
  return (Array.isArray(table.data) ? table.data : [])
    .map((row: unknown[]) => {
      const close = marketNumber(row[indexes.close]);
      const change = signedChange(
        indexes.sign >= 0 ? row[indexes.sign] : undefined,
        row[indexes.change],
      );
      const previousClose =
        close !== null && change !== null ? close - change : null;
      const symbol = text(row[indexes.symbol]);
      return {
        symbol,
        name: indexes.name >= 0 ? text(row[indexes.name]) : symbol,
        tradeDate,
        open: indexes.open >= 0 ? marketNumber(row[indexes.open]) : null,
        high: indexes.high >= 0 ? marketNumber(row[indexes.high]) : null,
        low: indexes.low >= 0 ? marketNumber(row[indexes.low]) : null,
        close,
        previousClose,
        change,
        changePercent: pct(close, previousClose),
        volume: marketNumber(row[indexes.volume]),
        turnoverValue: marketNumber(row[indexes.turnover]),
        source: "TWSE MI_INDEX 指定交易日",
        raw: Object.fromEntries(fields.map((field, index) => [field, row[index]])),
      };
    })
    .filter((row: ParsedDailyMarket) => /^\d{4,6}$/.test(row.symbol));
}

const objectValue = (row: Record<string, unknown>, names: string[]) => {
  for (const name of names) {
    if (Object.prototype.hasOwnProperty.call(row, name)) return row[name];
  }
  return undefined;
};

const dailyDate = (value: unknown) => {
  const raw = text(value).replaceAll("/", "").replaceAll("-", "");
  if (/^\d{8}$/.test(raw)) return normalizeTradeDate(raw);
  if (/^\d{7}$/.test(raw)) {
    const year = Number(raw.slice(0, 3)) + 1911;
    return `${year}-${raw.slice(3, 5)}-${raw.slice(5, 7)}`;
  }
  return "";
};

export function parseTpexDaily(payload: unknown): ParsedDailyMarket[] {
  const rows = Array.isArray(payload) ? payload : [];
  return rows
    .map((rawRow: unknown) => {
      const raw =
        rawRow && typeof rawRow === "object"
          ? (rawRow as Record<string, unknown>)
          : {};
      const symbol = text(
          objectValue(raw, ["SecuritiesCompanyCode", "Code", "證券代號"]),
        ),
        close = marketNumber(
          objectValue(raw, ["Close", "ClosingPrice", "收盤價"]),
        ),
        change = marketNumber(
          objectValue(raw, ["Change", "ChangeAmount", "漲跌價差"]),
        ),
        suppliedPrevious = marketNumber(
          objectValue(raw, [
            "PreviousClose",
            "ReferencePrice",
            "PreviousClosingPrice",
            "前日收盤價",
            "參考價",
          ]),
        ),
        previousClose =
          suppliedPrevious ??
          (close !== null && change !== null ? close - change : null);
      return {
        symbol,
        name: text(
          objectValue(raw, ["CompanyName", "SecuritiesCompanyName", "Name", "證券名稱"]),
        ) || symbol,
        tradeDate: dailyDate(
          objectValue(raw, ["Date", "TradeDate", "DataDate", "資料日期"]),
        ),
        open: marketNumber(objectValue(raw, ["Open", "OpeningPrice", "開盤價"])),
        high: marketNumber(objectValue(raw, ["High", "HighestPrice", "最高價"])),
        low: marketNumber(objectValue(raw, ["Low", "LowestPrice", "最低價"])),
        close,
        previousClose,
        change,
        changePercent: pct(close, previousClose),
        volume: marketNumber(objectValue(raw, ["TradingShares", "TradeVolume", "成交股數"])),
        turnoverValue: marketNumber(
          objectValue(raw, ["TransactionAmount", "TradingValue", "TradeValue", "成交金額"]),
        ),
        source: "TPEx 每日收盤 OpenAPI",
        raw,
      };
    })
    .filter((row: ParsedDailyMarket) => /^\d{4,6}$/.test(row.symbol));
}

// TPEx's dated daily-close export is an official alternative to the latest-only
// OpenAPI feed. Its reportDate belongs to the response, never the request URL.
export function parseTpexDatedDaily(payload: unknown): ParsedDailyMarket[] {
  const report = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const tradeDate = dailyDate(report.reportDate);
  if (!tradeDate || !Array.isArray(report.aaData)) return [];
  return report.aaData.map((row: unknown) => {
    const cells = Array.isArray(row) ? row : [];
    const symbol = text(cells[0]);
    const close = marketNumber(cells[2]);
    const change = marketNumber(cells[3]);
    const previousClose = close !== null && change !== null ? close - change : null;
    return {
      symbol, name: text(cells[1]), tradeDate,
      open: marketNumber(cells[4]), high: marketNumber(cells[5]),
      low: marketNumber(cells[6]), close, previousClose, change,
      changePercent: pct(close, previousClose), volume: marketNumber(cells[8]),
      turnoverValue: marketNumber(cells[9]),
      source: "TPEx 每日收盤指定日期官方資料", raw: { reportDate: report.reportDate, cells },
    };
  }).filter((row: ParsedDailyMarket) => /^\d{4}$/.test(row.symbol) &&
    row.name && row.close !== null && row.previousClose !== null &&
    row.turnoverValue !== null && row.turnoverValue >= 0);
}

/** The CSV linked by data.gov.tw/dataset/11371. Dates must be in the response. */
export function parseTpexOfficialCsv(body: string): ParsedDailyMarket[] {
  const lines: string[][] = [];
  let cell = '', row: string[] = [], quoted = false;
  for (let i = 0; i < body.length; i++) {
    const char = body[i];
    if (char === '"') {
      if (quoted && body[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (char === ',' && !quoted) { row.push(cell); cell = ''; }
    else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && body[i + 1] === '\n') i++;
      row.push(cell); if (row.some(Boolean)) lines.push(row);
      cell = ''; row = [];
    } else cell += char;
  }
  if (quoted) return [];
  row.push(cell); if (row.some(Boolean)) lines.push(row);
  const head = lines.findIndex(cells => ['代號', '名稱', '收盤']
    .every(field => cells.map(text).includes(field)));
  if (head < 0) return [];
  const fields = lines[head].map(text);
  const at = (name: string) => fields.indexOf(name);
  const reportDate = dailyDate(body.match(/資料日期\s*[:：,]\s*"?(\d{2,3}\/\d{1,2}\/\d{1,2})/)?.[1]);
  if (at('資料日期') < 0 && !reportDate) return [];
  const turnoverField = at('成交金額') >= 0 ? '成交金額' : '成交金額(元)';
  const required = ['代號', '名稱', '收盤', '漲跌', '開盤', '最高', '最低', '成交股數', turnoverField];
  if (required.some(field => at(field) < 0)) return [];
  return lines.slice(head + 1).map(cells => {
    const raw = Object.fromEntries(fields.map((field, index) => [field, cells[index]]));
    const symbol = text(cells[at('代號')]);
    const close = marketNumber(cells[at('收盤')]);
    const change = marketNumber(cells[at('漲跌')]);
    const previousClose = close !== null && change !== null ? close - change : null;
    return {
      symbol, name: text(cells[at('名稱')]), tradeDate: at('資料日期') >= 0 ? dailyDate(cells[at('資料日期')]) : reportDate,
      open: marketNumber(cells[at('開盤')]), high: marketNumber(cells[at('最高')]),
      low: marketNumber(cells[at('最低')]), close, previousClose, change,
      changePercent: pct(close, previousClose), volume: marketNumber(cells[at('成交股數')]),
      turnoverValue: marketNumber(cells[at(turnoverField)]),
      source: 'TPEx 政府開放資料上櫃股票收盤行情 CSV', raw,
    };
  }).filter(row => /^\d{4}$/.test(row.symbol) && row.tradeDate && row.name &&
    row.close !== null && row.close > 0 && row.previousClose !== null &&
    row.open !== null && row.high !== null && row.low !== null &&
    row.turnoverValue !== null && row.turnoverValue >= 0);
}

/** Official TPEx dated HTML export (o=htm). Never infer the date from the URL. */
export function parseTpexOfficialHtml(body: string): ParsedDailyMarket[] {
  const plain = body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ');
  const reportDate = plain.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/gi, ' ')
    .match(/資料日期\s*[:：]\s*(\d{2,3}\/\d{1,2}\/\d{1,2})/)?.[1];
  if (!reportDate || !dailyDate(reportDate)) return [];
  const decode = (s: string) => s.replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const tableRows = [...plain.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(match =>
    [...match[1].matchAll(/<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/gi)]
      .map(cell => decode(cell[1])));
  const heading = tableRows.findIndex(cells => ['代號', '名稱', '收盤', '成交金額(元)']
    .every(field => cells.includes(field)));
  if (heading < 0) return [];
  const columns = tableRows[heading];
  const index = (field: string) => columns.indexOf(field);
  const rows = tableRows.slice(heading + 1).filter(cells => /^\d{4}$/.test(cells[index('代號')] || ''));
  const csv = ['資料日期,' + columns.join(','), ...rows.map(cells =>
    [reportDate, ...cells].map(value => '"' + value.replaceAll('"', '""') + '"').join(','))].join('\n');
  return parseTpexOfficialCsv(csv).map(row => ({...row, source: 'TPEx 每日收盤官方 HTML'}));
}
