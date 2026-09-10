import type { Bar } from "@/lib/analysis";

export type Timeframe = "day" | "week" | "month";
export type AdjustmentAction = {
  date: string;
  beforePrice: number;
  afterPrice: number;
  factor: number;
  source: string;
};
export type AdjustedBar = Bar & {
  rawOHLC: Pick<Bar, "open" | "high" | "low" | "close">;
  adjustmentFactor: number;
};

const isoWeek = (date: string) => {
  const value = new Date(`${date}T00:00:00Z`);
  const day = value.getUTCDay() || 7;
  value.setUTCDate(value.getUTCDate() + 4 - day);
  const year = value.getUTCFullYear();
  const start = new Date(Date.UTC(year, 0, 1));
  return `${year}-W${String(Math.ceil((((value.getTime() - start.getTime()) / 86400000 + 1) / 7))).padStart(2, "0")}`;
};

export function aggregateBars(bars: Bar[], timeframe: Timeframe): Bar[] {
  if (timeframe === "day") return bars;
  const grouped = new Map<string, Bar[]>();
  for (const bar of bars) {
    const key = timeframe === "week" ? isoWeek(bar.date) : bar.date.slice(0, 7);
    grouped.set(key, [...(grouped.get(key) || []), bar]);
  }
  return [...grouped.values()].map((group) => ({
    date: group.at(-1)!.date,
    open: group[0].open,
    high: Math.max(...group.map((bar) => bar.high)),
    low: Math.min(...group.map((bar) => bar.low)),
    close: group.at(-1)!.close,
    volume: group.reduce((sum, bar) => sum + bar.volume, 0),
  }));
}

export function adjustmentActions(rows: any[]): AdjustmentAction[] {
  return (Array.isArray(rows) ? rows : [])
    .map((row) => {
      const beforePrice = Number(row.before_price),
        afterPrice = Number(row.after_price),
        factor = beforePrice > 0 && afterPrice > 0 ? afterPrice / beforePrice : NaN;
      return {
        date: String(row.date || ""),
        beforePrice,
        afterPrice,
        factor,
        source: "FinMind TaiwanStockDividendResult corporate action reference price",
      };
    })
    .filter(
      (row) =>
        /^\d{4}-\d{2}-\d{2}$/.test(row.date) &&
        Number.isFinite(row.factor) &&
        row.factor > 0,
    )
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Adjust historical OHLC only with a source-supplied reference-price factor.
 * No gap is inferred from a chart. Volume stays raw because source factors are
 * price factors, not guaranteed share-count factors.
 */
export function adjustDailyBars(bars: Bar[], actions: AdjustmentAction[]): AdjustedBar[] {
  return bars.map((bar) => {
    const factor = actions
      .filter((action) => bar.date < action.date)
      .reduce((value, action) => value * action.factor, 1);
    return {
      ...bar,
      open: bar.open * factor,
      high: bar.high * factor,
      low: bar.low * factor,
      close: bar.close * factor,
      rawOHLC: { open: bar.open, high: bar.high, low: bar.low, close: bar.close },
      adjustmentFactor: factor,
    };
  });
}

export function barsForView(
  rawBars: Bar[],
  actions: AdjustmentAction[],
  timeframe: Timeframe,
  adjusted: boolean,
) {
  const daily = adjusted ? adjustDailyBars(rawBars, actions) : rawBars;
  return aggregateBars(daily, timeframe);
}
