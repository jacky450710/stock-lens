export const MARKET_RECORD_VERSION = "2026-09-09-v4-mi-index";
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
  const close = marketNumber(input.close),
    change = marketNumber(input.change),
    providedPrevious = marketNumber(input.previousClose),
    providedPct = marketNumber(input.changePercent),
    previousClose =
      providedPrevious ??
      (close !== null && change !== null
        ? close - change
        : close !== null && providedPct !== null && providedPct > -100
          ? close / (1 + providedPct / 100)
          : null),
    computed = verifiedChangePercent(close, previousClose),
    tradeDate = normalizeTradeDate(input.tradeDate),
    turnoverValue = marketNumber(input.turnoverValue),
    volume = marketNumber(input.volume);
  let status: MarketStatus = "valid",
    validationError: string | null = null;
  if (
    !/^\d{4,6}$/.test(String(input.symbol)) ||
    (expected?.symbol !== undefined && String(input.symbol) !== String(expected.symbol)) ||
    (expected?.tradeDate !== undefined &&
      tradeDate !== normalizeTradeDate(expected.tradeDate)) ||
    !tradeDate ||
    close === null ||
    close <= 0 ||
    previousClose === null ||
    previousClose <= 0 ||
    turnoverValue === null ||
    turnoverValue < 0 ||
    change === null
  ) {
    status = "dataUnavailable";
    validationError = "missing_or_mismatched_same_day_market_fields";
  } else if (
    computed === null ||
    (change !== null &&
      Math.abs(change - (close - previousClose)) > 0.0001) ||
    (providedPct !== null && Math.abs(providedPct - computed) > 0.08)
  ) {
    status = "invalid";
    validationError = "change_percent_mismatch";
  }
  return {
    symbol: String(input.symbol),
    name: String(input.name || input.symbol),
    market: String(input.market || ""),
    tradeDate,
    open: marketNumber(input.open),
    high: marketNumber(input.high),
    low: marketNumber(input.low),
    close,
    previousClose,
    change:
      change ??
      (close !== null && previousClose !== null ? close - previousClose : null),
    changePercent: computed,
    volume,
    turnoverValue,
    source: String(input.source || ""),
    fetchedAt: String(input.fetchedAt || new Date().toISOString()),
    status,
    validationError,
  };
}
