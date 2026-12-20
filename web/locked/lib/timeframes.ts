import {validDailyBar,type DailyRecord} from './canonical-daily';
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

export const isoWeek = (date: string) => {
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
  for (const bar of [...bars].sort((a,b)=>a.date.localeCompare(b.date))) {
    const key = timeframe === "week" ? isoWeek(bar.date) : bar.date.slice(0, 7);
    grouped.set(key, [...(grouped.get(key) || []), bar]);
  }
  return [...grouped.values()].map((group) => ({
    date: group.at(-1)!.date,
    open: group[0].open,
    high: Math.max(...group.map((bar) => bar.high)),
    low: Math.min(...group.map((bar) => bar.low)),
    close: group.at(-1)!.close,
    volumeBasis: group[0].volumeBasis,
    volume: group.reduce((sum, bar) => sum + bar.volume, 0),
    ...(group.some(bar=>bar.volumeBasisPending===true||bar.volumeBasis!==group[0].volumeBasis)?{volumeBasisPending:true}:{}),
    turnoverValue: group.every(b=>typeof b.turnoverValue==="number")?group.reduce((sum,b)=>sum+b.turnoverValue!,0):null,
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

export function validatedAdjusted(raw:DailyRecord[],rows:any[],symbol:string){
 const byDate=new Map<string,any>();
 for(const row of rows){if(String(row.stock_id)!==symbol)throw Error('ADJUSTED_SYMBOL_MISMATCH');if(byDate.has(row.date))throw Error('ADJUSTED_DUPLICATE_DATE');byDate.set(row.date,row)}
 if(!raw.length)throw Error('還原價格資料不足');
 const adjusted=raw.map(b=>{
  const r=byDate.get(b.date);if(!r)throw Error('還原價格資料不足：'+b.date);
  const a={open:r.open,high:r.max,low:r.min,close:r.close},factor=a.close/b.close;
  if(!Number.isFinite(factor)||factor<=0||!validDailyBar({...b,...a}))throw Error('INVALID_ADJUSTED_OHLC');
  for(const k of ['open','high','low','close'] as const)if(Math.abs(a[k]-b[k]*factor)>.03+Math.abs(a[k])*.0001)throw Error('ADJUSTMENT_FACTOR_MISMATCH');
  return {...b,...a,source:'FinMind TaiwanStockPriceAdj',rawOHLC:{open:b.open,high:b.high,low:b.low,close:b.close},adjustedOHLC:a,adjustmentFactor:factor,previousClose:null,change:null,changePercent:null};
 });
 if(Math.abs(adjusted.at(-1)!.adjustmentFactor-1)>.0001)throw Error('還原基準日與最新日線不一致');
 return adjusted;
}
