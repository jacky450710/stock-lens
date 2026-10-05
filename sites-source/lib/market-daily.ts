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
  // Requested dates cannot substitute for an official response date.
  const tradeDate = normalizeTradeDate(payload?.date);
  if (payload?.stat !== 'OK' || !tradeDate || tradeDate !== normalizeTradeDate(requestedDate)) return [];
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
  // Historical TPEx dailyQuotes tables and latest OpenAPI rows share the contract.
  const raw: any = payload;
  const table = raw?.tables?.find((t: any) => Array.isArray(t.fields) && t.fields.includes('代號') && (t.fields.includes('收盤') || t.fields.includes('收盤價')));
  const aliases: Record<string, string> = { '代號': 'SecuritiesCompanyCode', '名稱': 'CompanyName', '收盤': 'Close', '漲跌': 'Change', '開盤': 'Open', '最高': 'High', '最低': 'Low', '成交股數': 'TradingShares', '成交金額': 'TransactionAmount', '證券代號':'SecuritiesCompanyCode', '證券名稱':'CompanyName', '收盤價':'Close', '開盤價':'Open', '最高價':'High', '最低價':'Low', '漲跌價差':'Change' };
  const rows = Array.isArray(payload) ? payload : raw?.stat === 'ok' && table && Number(table.totalCount) === table.data?.length
    ? table.data.map((r: unknown[]) => Object.fromEntries([['Date', raw.date], ...table.fields.map((f: string, i: number) => [aliases[f] || f, r[i]])])) : [];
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
        volume: marketNumber(objectValue(raw, ["TradingShares", "TradingVolume", "TradeVolume", "成交股數"])),
        turnoverValue: marketNumber(
          objectValue(raw, ["TransactionAmount", "TradingAmount", "TradingValue", "TradeValue", "成交金額"]),
        ),
        source: "TPEx 每日收盤 OpenAPI",
        raw,
      };
    })
    .filter((row: ParsedDailyMarket) => /^\d{4,6}$/.test(row.symbol));
}
