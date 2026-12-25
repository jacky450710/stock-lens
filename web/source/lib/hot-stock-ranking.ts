import {normalize} from './catalog';
import {validDate} from './data-integrity';
import {latestResultQuotes,resultStockKey} from './screen-result-filters';
import {stockPriceLimit} from './stock-price-limit';
import type {MarketName,TodayQuote,TodaySnapshot} from './today-dashboard-model';

export const hotRankingTabs=[
 ['strong','強勢股'],['weak','弱勢股'],['volume','成交量'],['turnover','成交額'],
 ['limitUp','漲停股'],['limitDown','跌停股'],['monthHigh','股價月新高'],['monthLow','股價月新低'],
] as const;
export type HotRanking=typeof hotRankingTabs[number][0];
export type HotHistory={symbol:string;market:MarketName;date:string;closes:number[];
 windowStart?:string;change20?:number;newHigh?:boolean;newLow?:boolean};
export type HotHistoryPublication={kind:'hot-history-market';asOf:string;generationId:string;records:HotHistory[]};
export const hotTrendBatchSize=6;
export type HotTrendRow={market:MarketName;symbol:string;prices:number[];daily:HotHistory|null;industry:string|null};
export function selectHotSparkline(quote:TodayQuote,cached?:number[],published?:HotTrendRow,series?:HotHistory){
 const previous=officialQuoteChange(quote);
 const base=quote.changeComparisonOnly?null:quote.previousClose??(positive(quote.close)&&previous!==null?quote.close-previous:null);
 const minutes=[cached,published?.prices].find(values=>values&&values.length>=2&&values.every(positive));
 if(minutes&&positive(base))return {values:minutes,base,kind:'intraday' as const,label:'當日走勢'};
 const daily=[published?.daily,series].find(row=>row?.date===quote.date&&row.closes.length>=2&&
  row.closes.at(-1)===quote.close&&row.closes.every(positive));
 return daily?{values:daily.closes,base:daily.closes[0],kind:'daily' as const,
  label:daily.closes.length===20?'近20日走勢':`近 ${daily.closes.length} 日走勢`}:null;
}
export function hotIndustryLabel(fine?:string|null,official?:string|null){
 return fine?.trim()||official?.trim()||null;
}
export function hotTrendSymbols(value:string){
 const keys=value.split(',');
 if(keys.length>hotTrendBatchSize||new Set(keys).size!==keys.length||
    keys.some(key=>!/^(TWSE|TPEx):[1-9]\d{3}$/.test(key)))return null;
 return keys.map(key=>{
  const [market,symbol]=key.split(':');
  return {market:market as MarketName,symbol};
 });
}

const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const positive=(value:unknown):value is number=>finite(value)&&value>0;

export function summarizeHotHistory(input:unknown,symbol:string,market:MarketName,date:string):HotHistory|null{
 if(!Array.isArray(input))return null;
 const days=new Map<string,{date:string;close:number;high:number|null;low:number|null}>();
 for(const row of input){
  if(!Array.isArray(row)||row.length!==7)continue;
  const [day,,high,low,close,shares,vendor]=row;
  if(!validDate(day)||day>date||!positive(close)||!positive(shares)||!(vendor===0||vendor===1))continue;
  days.set(day,{date:day,close,high:positive(high)&&high>=close?high:null,
   low:positive(low)&&low<=close?low:null});
 }
 const bars=[...days.values()].sort((a,b)=>a.date.localeCompare(b.date)).slice(-21);
 const last=bars.at(-1);
 if(!last||last.date!==date)return null;
 const summary:HotHistory={symbol,market,date,closes:bars.slice(-20).map(bar=>bar.close)};
 if(bars.length<21)return summary;
 const prior=bars.slice(0,-1);
 summary.windowStart=prior[0].date;
 summary.change20=(last.close/prior[0].close-1)*100;
 summary.newHigh=prior.every(bar=>bar.close<last.close)||
  last.high!==null&&prior.every(bar=>bar.high!==null&&bar.high<last.high!);
 summary.newLow=prior.every(bar=>bar.close>last.close)||
  last.low!==null&&prior.every(bar=>bar.low!==null&&bar.low>last.low!);
 return summary;
}

export function officialQuoteChange(quote:TodayQuote){
 return finite(quote.change)?quote.change:positive(quote.previousClose)&&positive(quote.close)
  ?quote.close-quote.previousClose:null;
}

export function hotQuoteLimit(quote:TodayQuote){
 const change=officialQuoteChange(quote);
 const previousClose=positive(quote.previousClose)?quote.previousClose:
  positive(quote.close)&&change!==null?quote.close-change:null;
 if(!positive(previousClose))return null;
 return stockPriceLimit({...quote,hasTrade:positive(quote.shares),changeUnavailable:quote.changeComparisonOnly,previousClose});
}

export function rankHotStocks(snapshot:TodaySnapshot|null,ranking:HotRanking,history:Map<string,HotHistory>,query=''){
 const search=normalize(query);
 const quotes=latestResultQuotes(snapshot);
 const date=quotes.values().next().value?.date;
 const starts=new Map((['TWSE','TPEx'] as const).map(market=>{
  const sessions=(snapshot?.calendarByMarket?.[market]??snapshot?.calendar??[]).filter(day=>date&&day<=date);
  return [market,sessions.at(-1)===date?sessions.at(-21):undefined];
 }));
 const rows=[];
 for(const quote of quotes.values()){
  if(!/^[1-9]\d{3}$/.test(quote.symbol)||!positive(quote.close)||!positive(quote.shares)||
     (search&&!normalize(quote.name+quote.symbol).includes(search)))continue;
  const candidate=history.get(resultStockKey(quote));
  const series=candidate?.date===quote.date&&candidate.closes.at(-1)===quote.close?candidate:undefined;
  // When the verified market calendar is present, suspended/missing sessions
  // must not silently turn a longer lookback into a 20-session breakout.
  const monthly=series?.windowStart&&series.windowStart===starts.get(quote.market)?series:undefined;
  const limit=hotQuoteLimit(quote);
  let score:number|null;
  switch(ranking){
   case 'strong':case 'weak':score=finite(quote.pct)?(ranking==='weak'?-quote.pct:quote.pct):null;break;
   case 'volume':score=quote.shares;break;
   case 'turnover':score=positive(quote.turnover)?quote.turnover:null;break;
   case 'limitUp':case 'limitDown':score=limit===(ranking==='limitUp'?'up':'down')?quote.shares:null;break;
   case 'monthHigh':case 'monthLow':score=monthly?.[ranking==='monthHigh'?'newHigh':'newLow']&&finite(monthly.change20)
    ?(ranking==='monthLow'?-monthly.change20:monthly.change20):null;break;
  }
  if(score!==null)rows.push({quote,limit,series,change20:monthly?.change20,score});
 }
 return rows.sort((a,b)=>b.score-a.score||a.quote.symbol.localeCompare(b.quote.symbol)||a.quote.market.localeCompare(b.quote.market));
}

/** Real line segments, split where they cross the reference. */
export function sparklineSegments(values:number[],base:number){
 const min=Math.min(base,...values),max=Math.max(base,...values);
 const y=(value:number)=>max===min?12:21-(value-min)/(max-min)*18;
 const points=values.map((value,i)=>({x:2+i*68/(values.length-1),y:y(value),value}));
 const lines=points.slice(1).flatMap((b,i)=>{
  const a=points[i],aboveA=a.value>=base,aboveB=b.value>=base;
  if(aboveA===aboveB)return [{a,b,above:aboveB}];
  const crossing={x:a.x+(b.x-a.x)*(base-a.value)/(b.value-a.value),y:y(base),value:base};
  return [{a,b:crossing,above:aboveA},{a:crossing,b,above:aboveB}];
 });
 return {reference:y(base),lines};
}
