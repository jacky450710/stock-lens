import {validDate} from './data-integrity';
import type {MarketName,TodayStock,StockFlowDay} from './today-dashboard-model';
type ObjectValue=Record<string,unknown>;
const object=(v:unknown):ObjectValue=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as ObjectValue:{};
const number=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:typeof v==='string'&&v.trim()!==''&&Number.isFinite(Number(v))?Number(v):null;
/** Owner NAS analysis schema: row identity/units inherit the stock/container, not mandatory duplicated fields. */
export function parseNasAnalysisShard(input:unknown,market:MarketName,prefix:string){
 const shard=object(input),stocks:TodayStock[]=[],issues:{symbol:string;errorCode:string}[]=[];
 if(!Array.isArray(shard.stocks)||shard.stocks.length>100||shard.market!==undefined&&shard.market!==market||shard.prefix!==undefined&&String(shard.prefix)!==prefix||shard.unit!==undefined&&shard.unit!=='shares')throw Error('NAS_ANALYSIS_SHARD_IDENTITY_INVALID');
 const identities=new Set<string>();
 for(const value of shard.stocks){const stock=object(value),symbol=String(stock.symbol||'');
  if(!/^\d{4}$/.test(symbol)||symbol.slice(0,2)!==prefix||stock.market!==undefined&&stock.market!==market||identities.has(symbol)||!Array.isArray(stock.daily)||stock.daily.length>366){issues.push({symbol,errorCode:'NAS_ANALYSIS_STOCK_IDENTITY_INVALID'});continue;}identities.add(symbol);
  const days=new Map<string,StockFlowDay>(),conflicts=new Set<string>();
  for(const item of stock.daily){
   const row=object(item),date=String(row.date||'');
   const foreign=number(row.foreign),trust=number(row.trust),dealer=number(row.dealer);
   // Some exports serialize share counts as strings or omit the redundant total.
   const total=row.total==null&&foreign!==null&&trust!==null&&dealer!==null?foreign+trust+dealer:number(row.total);
   if(!validDate(date)||row.symbol!==undefined&&String(row.symbol)!==symbol||row.unit!==undefined&&row.unit!=='shares'||
    foreign===null||trust===null||dealer===null||total===null||![foreign,trust,dealer,total].every(Number.isSafeInteger)||foreign+trust+dealer!==total){
    issues.push({symbol,errorCode:'NAS_ANALYSIS_DAILY_ROW_INVALID'});continue;
   }
   const day:StockFlowDay={date,foreign,trust,dealer,total},old=days.get(date);if(old&&['foreign','trust','dealer','total'].some(k=>old[k as keyof StockFlowDay]!==day[k as keyof StockFlowDay])){days.delete(date);conflicts.add(date);issues.push({symbol,errorCode:'NAS_ANALYSIS_DATE_CONFLICT'});}else if(!conflicts.has(date))days.set(date,day);
  }
  if(!days.size){issues.push({symbol,errorCode:'NAS_ANALYSIS_NO_VALID_DAYS'});continue;}
  const q=object(stock.quote),quote={close:(number(q.close)??0)>0?number(q.close):null,shares:Number.isSafeInteger(number(q.shares??q.volume))&&(number(q.shares??q.volume)??-1)>=0?number(q.shares??q.volume):null,pct:number(q.changePercent),date:String(q.date||q.tradeDate||'')};
  stocks.push({symbol,market,name:String(stock.name||symbol),sourceGeneration:typeof shard.generationId==='string'?shard.generationId:undefined,quote,days:[...days.values()].sort((a,b)=>a.date.localeCompare(b.date)).slice(-60)});
 }
 return {stocks,issues,sourceGeneration:typeof shard.generationId==='string'?shard.generationId:null};
}
