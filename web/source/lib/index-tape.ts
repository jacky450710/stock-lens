import type {Bar} from './analysis';
import type {MarketName} from './today-dashboard-model';

export const indexNames = {TWSE:'加權指數', TPEx:'櫃買指數'};
export const indexSymbols = {TWSE:'^TWII', TPEx:'^TWOII'};
export type IndexInterval = 'tape'|'15m'|'60m'|'daily';
export const indexScreen = (market:MarketName, interval:IndexInterval) => 'index-'+market+'-'+interval;
export const isIndexScreen = (key:string) => /^index-(TWSE|TPEx)-(tape|15m|60m|daily)$/.test(key);
export type IndexBar = Bar & {fiveMinuteVolume?:number};
export type IndexTape = {asOf:string; bars:IndexBar[]; previous:number|null; time:string};
export type CashIndex = {date:string; close:number|null; change:number|null; turnover:number|null; previousTurnover:number|null};
export type ChipDay = {date:string;foreign?:number;trust?:number;dealer?:number;total?:number;financingBalance?:number;financingChange?:number;shortBalance?:number;shortChange?:number;maintenance?:number};
export type ChipsReport = {historyByMarket?:Partial<Record<MarketName,ChipDay[]>>;targetTradeDate:string; futuresTradeDate?:string|null; putCallTradeDate?:string|null; values:Record<string,number|null>; indices?:Partial<Record<MarketName,CashIndex>>; previousTurnover?:Partial<Record<MarketName,number>>};
export const taipeiStamp = (seconds:number) => new Date((seconds+8*3600)*1000).toISOString().slice(0,19);
