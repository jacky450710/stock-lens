import type {Bar} from './analysis';
import type {MarketName} from './today-dashboard-model';

export const indexNames = {TWSE:'加權指數', TPEx:'櫃買指數'};
export const indexSymbols = {TWSE:'^TWII', TPEx:'TPEx'};
export type IndexInterval = 'tape'|'15m'|'60m'|'daily';
export const indexScreen = (market:MarketName, interval:IndexInterval) => 'index-'+market+'-'+interval;
export const isIndexScreen = (key:string) => /^index-(TWSE|TPEx)-(tape|15m|60m|daily)$/.test(key);
export type IndexBar = Bar & {fiveMinuteVolume?:number;previousClose?:number|null;provisional?:boolean};
export type IndexTape = {asOf:string; bars:IndexBar[]; previous:number|null; time:string};
export type CashIndex = {date:string; close:number|null; open?:number; high?:number; low?:number; previousClose?:number|null; change:number|null; turnover:number|null; previousTurnover:number|null};
export type ChipDay = {date:string;foreign?:number;trust?:number;dealer?:number;total?:number;financingBalance?:number;financingChange?:number;shortBalance?:number;shortChange?:number;maintenance?:number};
export type ChipsReport = {historyByMarket?:Partial<Record<MarketName,ChipDay[]>>;targetTradeDate:string; futuresTradeDate?:string|null; putCallTradeDate?:string|null; values:Record<string,number|null>; indexDaily?:Partial<Record<MarketName,IndexBar[]>>; indices?:Partial<Record<MarketName,CashIndex>>; previousTurnover?:Partial<Record<MarketName,number>>};
export const taipeiStamp = (seconds:number) => new Date((seconds+8*3600)*1000).toISOString().slice(0,19);

/** Merge only equal trading dates. An intraday update cannot overwrite a completed bar. */
export function mergeIndexDays(...series:IndexBar[][]):IndexBar[]{
 const days=new Map<string,IndexBar>();
 for(const bars of series)for(const bar of bars){
  const saved=days.get(bar.date);
  if(saved&&!saved.provisional&&bar.provisional)continue;
  const keepVolume=bar.volumeBasisPending&&saved&&!saved.volumeBasisPending;
  days.set(bar.date,{...bar,...(keepVolume?{volume:saved.volume,volumeBasisPending:false}:{}),
   turnoverValue:bar.turnoverValue??saved?.turnoverValue??null,
   previousClose:bar.previousClose??saved?.previousClose});
 }
 return [...days.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
