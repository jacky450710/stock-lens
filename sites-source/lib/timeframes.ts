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
    volume: group.reduce((sum, bar) => sum + bar.volume, 0),
    turnoverValue: group.every(b=>typeof b.turnoverValue==="number")?group.reduce((sum,b)=>sum+b.turnoverValue!,0):null,
  }));
}

export function adjustmentActions(rows: any[], source = 'FinMind TaiwanStockDividendResult corporate action reference price'): AdjustmentAction[] {
  return (Array.isArray(rows) ? rows : [])
    .map((row) => {
      const beforePrice = Number(row.before_price ?? row.before_close ?? row.ClosingPriceonTheLastTradingDay),
        // Dividend `reference_price` only subtracts cash; `after_price` is the
        // ex-right/ex-dividend reference and also covers stock distributions.
        afterPrice = Number(row.after_price ?? row.after_ref_close ?? row.PostReductionReferencePrice),
        factor = beforePrice > 0 && afterPrice > 0 ? afterPrice / beforePrice : NaN;
      return {
        date: String(row.date || ""),
        beforePrice,
        afterPrice,
        factor,
        source,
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
export function adjustDailyBars<T extends Bar>(bars: T[], actions: AdjustmentAction[]): (T & AdjustedBar)[] {
  const latest = bars.at(-1)?.date;
  const unique = new Map<string, AdjustmentAction>();
  for (const action of actions) {
    if (!Number.isFinite(action.factor) || action.factor <= 0) throw Error('INVALID_ACTION_FACTOR');
    if (!latest || action.date > latest) continue;
    const previous = unique.get(action.date);
    if (previous && Math.abs(previous.factor - action.factor) > 1e-10) throw Error('CONFLICTING_ACTION_REFERENCE');
    unique.set(action.date, action);
  }
  return bars.map((bar) => {
    const factor = [...unique.values()]
      .filter((action) => bar.date < action.date)
      .reduce((value, action) => value * action.factor, 1);
    const adjusted = {
      ...bar,
      open: bar.open * factor,
      high: bar.high * factor,
      low: bar.low * factor,
      close: bar.close * factor,
      rawOHLC: { open: bar.open, high: bar.high, low: bar.low, close: bar.close },
      adjustmentFactor: factor,
    };
    if (!validDailyBar(adjusted)) throw Error('INVALID_ADJUSTED_OHLC');
    return adjusted;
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

export function validatedAdjusted(raw:DailyRecord[],rows:any[],symbol:string,providerRaw?:any[]){
 const byDate=new Map<string,any>();
 for(const row of rows){if(String(row.stock_id)!==symbol)throw Error('ADJUSTED_SYMBOL_MISMATCH');if(byDate.has(row.date))throw Error('ADJUSTED_DUPLICATE_DATE');byDate.set(row.date,row)}
 if(!raw.length)throw Error('還原價格資料不足');
 const sourceRaw=providerRaw?new Map(providerRaw.map(r=>[r.date,r])):null;
 if(providerRaw?.some(r=>String(r.stock_id)!==symbol)||sourceRaw&&sourceRaw.size!==providerRaw!.length)throw Error('ADJUSTED_RAW_SOURCE_MISMATCH');
 const factors=raw.map(b=>{
  if(!validDailyBar(b))throw Error('INVALID_RAW_OHLC');
  const r=byDate.get(b.date);if(!r)throw Error('還原價格資料不足：'+b.date);
  const s=sourceRaw?.get(b.date);
  if(sourceRaw&&!s)throw Error('ADJUSTED_RAW_DATE_MISSING');
  const reference=s?{...b,open:s.open,high:s.max,low:s.min,close:s.close}:b;
  const a={open:r.open,high:r.max,low:r.min,close:r.close},factor=a.close/reference.close;
  if(!Number.isFinite(factor)||factor<=0||!validDailyBar({...b,...a})||!validDailyBar(reference))throw Error('INVALID_ADJUSTED_OHLC');
  for(const k of ['open','high','low','close'] as const){
   if(Math.abs(a[k]-reference[k]*factor)>.03+Math.abs(a[k])*.0001)throw Error('ADJUSTMENT_FACTOR_MISMATCH');
   if(Math.abs(b[k]-reference[k])>.03+Math.abs(b[k])*.0001)throw Error('RAW_SOURCE_PRICE_BASIS_MISMATCH');
  }
  return factor;
 });
 const anchor=factors.at(-1)!;
 const adjusted=raw.map((b,i)=>{
  const factor=factors[i]/anchor;
  const a={open:b.open*factor,high:b.high*factor,low:b.low*factor,close:b.close*factor};
  if(!validDailyBar({...b,...a}))throw Error('INVALID_ADJUSTED_OHLC');
  return {...b,...a,source:'FinMind TaiwanStockPriceAdj',rawOHLC:{open:b.open,high:b.high,low:b.low,close:b.close},adjustedOHLC:a,adjustmentFactor:factor,previousClose:null,change:null,changePercent:null};
 });
 return adjusted;
}

/** Yahoo quote OHLC has splits applied already; adjclose also includes cash.
 * Recover native prices using explicit split ratios before validating factors.
 * Original volume is deliberately left outside this price-only conversion.
 */
export function yahooNativeRows(result:any,symbol:string){
 const q=result.indicators?.quote?.[0];
 if(!Array.isArray(result.timestamp)||!result.timestamp.length||!q)throw Error('YAHOO_RAW_UNAVAILABLE');
 const splits=Object.values(result.events?.splits||{}).map((event:any)=>{
  const ratio=Number(event.numerator)/Number(event.denominator);
  if(!Number.isFinite(ratio)||ratio<=0||!Number.isFinite(event.date))throw Error('INVALID_SPLIT_RATIO');
  return {date:new Date(event.date*1000).toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}),ratio};
 });
 const quotes:({stock_id:string}&Pick<Bar,'date'|'open'|'high'|'low'|'close'>)[]=result.timestamp.map((t:number,i:number)=>({stock_id:symbol,date:new Date(t*1000).toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}),open:q.open[i],high:q.high[i],low:q.low[i],close:q.close[i]}));
 const providerRaw:{stock_id:string;date:string;open:number;max:number;min:number;close:number}[]=quotes.map(b=>{
  const ratio=splits.filter(s=>b.date<s.date).reduce((n,s)=>n*s.ratio,1);
  return {stock_id:symbol,date:b.date,open:b.open*ratio,max:b.high*ratio,min:b.low*ratio,close:b.close*ratio};
 });
 return {providerRaw,quotes};
}
export function yahooAdjustmentRows(result:any,symbol:string){
 const adj=result.indicators?.adjclose?.[0]?.adjclose;
 if(!Array.isArray(adj))throw Error('YAHOO_ADJUSTMENT_UNAVAILABLE');
 const {providerRaw,quotes}=yahooNativeRows(result,symbol);
 const rows=quotes.map((b,i)=>{const factor=adj[i]/b.close;return {stock_id:symbol,date:b.date,open:b.open*factor,max:b.high*factor,min:b.low*factor,close:adj[i]}});
 return {rows,providerRaw,quotes};
}
