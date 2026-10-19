import {priceIntegrity} from './data-integrity';
export const MARKET_RECORD_VERSION = "daily-integrity-v5";
export type MarketStatus = "valid" | "invalid" | "dataUnavailable";
export type CanonicalMarketRecord = {
  symbol: string;
  name: string;
  market: string;
  tradeDate: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  previousClose: number | null;
  previousTradeDate?: string | null;
  changeUnavailable?: boolean;
  change: number | null;
  changePercent: number | null;
  volume: number | null;
  turnoverValue: number | null;
  source: string;
  fetchedAt: string;
  status: MarketStatus;
  validationError: string | null;
};

export const marketNumber = (value: unknown): number | null => {
  if (value === null || value === undefined) return null;
  const cleaned = String(value)
    .replaceAll(",", "")
    .replace(/[＋+]/g, "")
    .replace(/[－−]/g, "-")
    .trim();
  if (!cleaned || cleaned === "--" || cleaned === "---") return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
};
export const normalizeTradeDate = (value: unknown) => {
  const raw = String(value || "")
    .trim()
    .replaceAll("/", "-");
  if (/^\d{8}$/.test(raw))
    return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : "";
};
export const verifiedChangePercent = (
  close: number | null,
  previousClose: number | null,
) =>
  close !== null && previousClose !== null && previousClose > 0
    ? ((close - previousClose) / previousClose) * 100
    : null;

export function canonicalMarketRecord(
  input: Partial<CanonicalMarketRecord> & { symbol: string; name?: string },
  expected?: { symbol?: string; tradeDate?: string },
): CanonicalMarketRecord {
  try {
    const record=priceIntegrity({...input,tradeDate:normalizeTradeDate(input.tradeDate)},expected);
    const turnoverValue=marketNumber(input.turnoverValue);
    if(turnoverValue===null||turnoverValue<0)throw Error('PRICE_TURNOVER_INVALID');
    return {...record,name:String(input.name||input.symbol),turnoverValue,fetchedAt:input.fetchedAt||new Date().toISOString(),status:record.changeUnavailable?'dataUnavailable':'valid',validationError:record.changeUnavailable?'PREVIOUS_OFFICIAL_CLOSE_UNAVAILABLE':null} as CanonicalMarketRecord;
  } catch(e) {
    return {...input,symbol:String(input.symbol),name:String(input.name||input.symbol),tradeDate:normalizeTradeDate(input.tradeDate),close:marketNumber(input.close),previousClose:null,previousTradeDate:null,change:null,changePercent:null,changeUnavailable:true,status:'invalid',validationError:e instanceof Error?e.message:'PRICE_INVALID'} as CanonicalMarketRecord;
  }
}
