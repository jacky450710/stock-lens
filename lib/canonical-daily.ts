import type {Bar} from './analysis';
import {priceIntegrity,sourcePriority} from './data-integrity';

export const DAILY_VERSION = 'daily-v3-integrity';
export type DailyRecord = Bar & {
  symbol:string; tradeDate:string; previousClose:number|null;
  previousTradeDate:string|null; changeUnavailable:boolean;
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
  const chosen=new Map<string,Bar & Partial<DailyRecord>>();
  for(const b of input.filter(b=>b.date<today||(b.date===today&&closed))){const old=chosen.get(b.date);if(!old||sourcePriority(b.source||source)>=sourcePriority(old.source||source))chosen.set(b.date,b)}
  const rows=[...chosen.values()].sort((a,b)=>a.date.localeCompare(b.date));
  return rows.map((b,i)=>{
    if(!validDailyBar(b))throw Error(`INVALID_DAILY_OHLCV: ${symbol} ${b.date}`);
    if(b.symbol && b.symbol!==symbol)throw Error('DAILY_SYMBOL_MISMATCH');
    const officialPair=sourcePriority(b.source||source)===2&&b.previousTradeDate&&typeof b.previousClose==='number'&&b.previousClose>0;
    if(b.previousTradeDate&&b.previousTradeDate>=b.date)throw Error('PRICE_PREVIOUS_DATE_MISMATCH');
    const previousClose=officialPair?b.previousClose!:rows[i-1]?.close??null;
    const previousTradeDate=officialPair?b.previousTradeDate!:rows[i-1]?.date??null;
    const issues=typeof b.previousClose==='number'&&previousClose!==null&&Math.abs(b.previousClose-previousClose)>1e-6?['PROVIDER_PREVIOUS_CLOSE_MISMATCH']:[];
    return priceIntegrity({...b,symbol,tradeDate:b.date,previousClose,previousTradeDate,integrityIssues:issues,
      turnoverValue:typeof b.turnoverValue==='number'&&b.turnoverValue>=0?b.turnoverValue:null,
      market,source:b.source||source,fetchedAt:b.fetchedAt||now.toISOString(),status:'VALIDATED' as const},{symbol,market,now}) as DailyRecord;
  });
}
