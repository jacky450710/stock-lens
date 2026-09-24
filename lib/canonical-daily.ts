import type {Bar} from './analysis';

export const DAILY_VERSION = 'daily-v2';
export type DailyRecord = Bar & {
  symbol:string; tradeDate:string; previousClose:number|null;
  change:number|null; changePercent:number|null; turnoverValue:number|null;
  market:string; source:string; fetchedAt:string; status:'VALIDATED';
};
export function validDailyBar(b:Bar):boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(b.date) &&
    [b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite) &&
    b.open>0 && b.close>0 && b.low>0 && b.volume>=0 &&
    b.high>=Math.max(b.open,b.close) && b.low<=Math.min(b.open,b.close);
}
export function canonicalDaily(input:(Bar & Partial<DailyRecord>)[],symbol:string,market:string,source:string,now=new Date()):DailyRecord[] {
  const taipei=new Date(now.getTime()+8*3600000),today=taipei.toISOString().slice(0,10);
  const closed=taipei.getUTCHours()*60+taipei.getUTCMinutes()>=870;
  // A validated official daily close may arrive before the conservative 14:30
  // cutoff. Keep excluding today's unverified FinMind/Yahoo bars until then.
  const rows=[...new Map(input.filter(b=>b.date<today||(b.date===today&&(closed||/^TWSE MI_INDEX|^TPEx 每日收盤/.test(b.source||'')))).map(b=>[b.date,b])).values()].sort((a,b)=>a.date.localeCompare(b.date));
  return rows.map(b=>{
    if(!validDailyBar(b))throw Error(`INVALID_DAILY_OHLCV: ${symbol} ${b.date}`);
    if(b.symbol && b.symbol!==symbol)throw Error('DAILY_SYMBOL_MISMATCH');
    const previousClose=typeof b.previousClose==='number'&&b.previousClose>0?b.previousClose:null;
    const change=previousClose===null?null:b.close-previousClose;
    return {...b,symbol,tradeDate:b.date,previousClose,change,changePercent:previousClose===null?null:change!/previousClose*100,
      turnoverValue:typeof b.turnoverValue==='number'&&b.turnoverValue>=0?b.turnoverValue:null,
      market,source:b.source||source,fetchedAt:b.fetchedAt||now.toISOString(),status:'VALIDATED' as const};
  });
}
