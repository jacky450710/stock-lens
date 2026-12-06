import type {Bar} from './analysis';
import type {MarketName} from './today-dashboard-model';
import {validDate} from './data-integrity';

export const indexNames = {TWSE:'加權指數', TPEx:'櫃買指數'};
export const indexSymbols = {TWSE:'^TWII', TPEx:'TPEx'};
export type IndexInterval = 'tape'|'15m'|'60m'|'daily';
export const indexScreen = (market:MarketName, interval:IndexInterval) => 'index-'+market+'-'+interval;
export const isIndexScreen = (key:string) => /^index-(TWSE|TPEx)-(tape|15m|60m|daily)$/.test(key);
export type IndexBar = Bar & {fiveMinuteVolume?:number;previousClose?:number|null;provisional?:boolean};
export type IndexTape = {asOf:string; bars:IndexBar[]; previous:number|null; time:string;
 volumeBasis?:'official'|'minute-candles';volumeMinutes?:number;closingPrice?:number};
type PublishedTape={date:string;previousClose:number|null;amountUnit:'TWD_100M';
 volumeBasis?:IndexTape['volumeBasis'];volumeMinutes:number;turnoverMode?:'interval';closingPrice?:number|null;
 rows:Array<[string,number,number,number,number,number|null]>};
export type CashIndex = {date:string; close:number|null; open?:number; high?:number; low?:number; previousClose?:number|null; change:number|null; turnover:number|null; previousTurnover:number|null};
export type ChipDay = {date:string;foreign?:number;trust?:number;dealer?:number;total?:number;financingBalance?:number;financingChange?:number;shortBalance?:number;shortChange?:number;maintenance?:number};
export type ChipsReport = {historyByMarket?:Partial<Record<MarketName,ChipDay[]>>;targetTradeDate:string; futuresTradeDate?:string|null; putCallTradeDate?:string|null; values:Record<string,number|null>; indexDaily?:Partial<Record<MarketName,IndexBar[]>>; indices?:Partial<Record<MarketName,CashIndex>>; indexTape?:Partial<Record<MarketName,PublishedTape>>; previousTurnover?:Partial<Record<MarketName,number>>};
export const taipeiStamp = (seconds:number) => new Date((seconds+8*3600)*1000).toISOString().slice(0,19);

/** Translate the NAS publication into the same intraday series used by both charts. */
export function publishedIndexTape(report:ChipsReport|null|undefined,market:MarketName):IndexTape|undefined{
 const entry=report?.indexTape?.[market];
 if(!entry||entry.amountUnit!=='TWD_100M'||!validDate(entry.date)||entry.date>report!.targetTradeDate||
  !Array.isArray(entry.rows)||entry.rows.length>271)return;
 // Older TPEx reports may have published cumulative figures in the amount column.
 const intervalAmounts=market==='TWSE'||entry.turnoverMode==='interval';
 const bars:IndexBar[]=[];
 let last='';
 for(const row of entry.rows){
  if(!Array.isArray(row))return;
  const [clock,open,high,low,close,amount]=row;
  if(!/^\d{2}:[0-5]\d$/.test(clock)||clock<'09:00'||clock>'13:30'||clock<=last||
    ![open,high,low,close].every(v=>Number.isFinite(v)&&v>0)||low>Math.min(open,close)||high<Math.max(open,close))return;
  last=clock;
  bars.push({date:`${entry.date}T${clock}:00+08:00`,open,high,low,close,volume:0,volumeBasisPending:true,
   turnoverValue:intervalAmounts&&typeof amount==='number'&&Number.isFinite(amount)&&amount>=0?amount*1e8:null});
 }
 if(!bars.length)return;
 const volumeBasis=intervalAmounts&&(entry.volumeBasis==='official'||entry.volumeBasis==='minute-candles')?entry.volumeBasis:undefined;
 const closingPrice=last==='13:30'&&entry.closingPrice===bars.at(-1)?.close?entry.closingPrice:undefined;
 return {asOf:entry.date,bars,previous:typeof entry.previousClose==='number'&&entry.previousClose>0?entry.previousClose:null,
  time:last,closingPrice,volumeBasis,volumeMinutes:[1,5,15,30,60].includes(entry.volumeMinutes)?entry.volumeMinutes:1};
}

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
