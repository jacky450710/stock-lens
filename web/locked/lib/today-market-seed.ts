import type {TodaySnapshot,TodayQuote} from './today-dashboard-model';
/** Existing market response is independently renderable before institutional shards. */
export function dashboardMarketSeed(input:unknown):TodaySnapshot|null{
 if(!input||typeof input!=='object')return null;const r=input as Record<string,unknown>;if(!Array.isArray(r.stocks))return null;
 const quotes:TodayQuote[]=r.stocks.flatMap(value=>{if(!value||typeof value!=='object')return [];const q=value as Record<string,unknown>,symbol=String(q.symbol||''),market=q.market==='TWSE'||q.market==='上市'?'TWSE':q.market==='TPEx'||q.market==='上櫃'?'TPEx':null,date=String(q.tradeDate||q.dataDate||q.date||''),number=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:null;if(!market||!/^\d{4,6}$/.test(symbol)||!/^\d{4}-\d{2}-\d{2}$/.test(date))return [];return [{symbol,name:String(q.name||symbol),market,date,close:number(q.close),pct:number(q.changePercent),shares:number(q.shares??q.volume),turnover:number(q.turnoverValue??q.turnover),open:number(q.open),high:number(q.high),low:number(q.low),change:number(q.change),previousClose:number(q.previousClose??q.previous),previousTradeDate:typeof q.previousTradeDate==='string'?q.previousTradeDate:null,changeComparisonOnly:q.changeComparisonOnly===true}];});
 if(!quotes.length)return null;const calendar=[...new Set(quotes.map(q=>q.date))].sort(),date=calendar.at(-1)!;
 return {generationId:String(r.generationId||'market-only'),date,generatedAt:String(r.fetchedAt||date+'T00:00:00Z'),quotes,sectors:[],calendar,masterCount:quotes.length,shardCount:0};
}
