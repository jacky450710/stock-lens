import {validDate} from './data-integrity';

export const MA_CROSS_PAGE_SIZE = 6;

type CloseBar = {date: string; close: number; provisional?: boolean};
export type ScreenMaCross = {
 date: string;
 previousDate: string;
 close: number;
 samples: number;
 three: boolean;
 four?: boolean;
};

/** Only observed daily closes count toward both moving-average windows. */
export function screenMaCross(bars: CloseBar[]): ScreenMaCross | undefined {
 const days = [...new Map(bars.filter(row=>validDate(row.date)&&!row.provisional&&
  Number.isFinite(row.close)&&row.close>0).map(row=>[row.date,row])).values()]
  .sort((a,b)=>a.date.localeCompare(b.date)).slice(-61);
 if (days.length < 21) return;
 const today = days.at(-1)!, yesterday = days.at(-2)!;
 const above = (period: number, offset: number) => {
  const end = days.length - offset, close = days[end - 1].close;
  // Summing price differences also keeps exactly flat windows at zero.
  const values = days.slice(end - period,end);
  const delta = values.reduce((sum,row)=>sum + (close - row.close),0);
  const roundoff = Number.EPSILON * period * Math.max(...values.map(row=>row.close));
  return delta > roundoff;
 };
 const newlyAbove = (periods: number[]) => periods.every(period=>above(period,0)) &&
  periods.some(period=>!above(period,1));
 return {date:today.date,previousDate:yesterday.date,close:today.close,samples:days.length,
  three:newlyAbove([5,10,20]),...(days.length >= 61 ? {four:newlyAbove([5,10,20,60])}: {})};
}
