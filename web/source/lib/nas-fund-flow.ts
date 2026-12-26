import {dashboardBaseline,dashboardPriceDates} from './today-settlement';
import {fundSectorDefinitions,type FundDay} from './fund-sector-model';
import {withDailyChange} from './daily-change';
import type {TodayQuote,TodaySnapshot,TodayStock} from './today-dashboard-model';
/** Same R2 histories as Today, adapted to the existing interactive flow/detail components.
 * Historical amounts use latest close estimates; latest-day volume is never backdated. */
export function nasFundFlow(snapshot:TodaySnapshot,stocks:TodayStock[]){
 const baseline=dashboardBaseline(snapshot,stocks),members=new Set(fundSectorDefinitions([]).flatMap(d=>d.ids)),quotes=new Map(snapshot.quotes.map(q=>[q.market+':'+q.symbol,q])),byDate=new Map<string,FundDay['rows']>();
 for(const stock of stocks){if(!members.has(stock.symbol))continue;const quote=quotes.get(stock.market+':'+stock.symbol),price=quote?.close??stock.quote?.close??null;
  for(const day of stock.days){if(day.date>baseline.date)continue;const rows=byDate.get(day.date)||[],sameDate=quote?.date===day.date;
   rows.push({id:stock.symbol,name:quote?.name||stock.name||stock.symbol,market:stock.market,industry:'',date:day.date,institutionalDate:day.date,foreign:day.foreign,trust:day.trust,dealer:day.dealer,total:day.total,close:price,changePct:sameDate?quote?.pct:null,volume:sameDate?quote?.shares:null,turnover:sameDate?quote?.turnover:null});byDate.set(day.date,rows);
  }
 }
 for(const day of snapshot.calendar)if(!byDate.has(day))byDate.set(day,[]);
 const days=[...byDate].sort(([a],[b])=>a.localeCompare(b)).slice(-40).map(([date,rows])=>({date,rows}));
 return {days,date:baseline.date,rows:days.find(d=>d.date===baseline.date)?.rows||[],priceDates:dashboardPriceDates(snapshot),baseline};
}

type MemberPrice = {id:string;price:number|null;priceDate:string|null;changePct:number|null};
const finite = (value:unknown): value is number => typeof value==='number' && Number.isFinite(value);

/** The fund-flow date belongs to the institutions. Only explicit replays pin the quote date to it. */
export function sectorMemberPrices<T extends MemberPrice>(
 members:T[], snapshot:TodaySnapshot|null|undefined, stocks:TodayStock[], replayDate?:string,
): (T & {change:number|null})[] {
 if(!snapshot) return members.map(member=>({...member,change:null}));
 const date=replayDate || snapshot.quoteDate || snapshot.date;
 const ids=new Set(members.map(m=>m.id));
 const bySymbol=new Map(stocks.filter(s=>ids.has(s.symbol) &&
  (!s.sourceGeneration || s.sourceGeneration===snapshot.generationId)).map(s=>[s.symbol,s]));
 const quotes=new Map<string,TodayQuote|null>();
 for(const quote of snapshot.quotes){
  if(!ids.has(quote.symbol) || quote.date!==date) continue;
  const stock=bySymbol.get(quote.symbol);
  if(stock && stock.market!==quote.market) continue;
  // Without an institutional record only an unambiguous market can be matched.
  quotes.set(quote.symbol,quotes.has(quote.symbol)?null:quote);
 }
 return members.map(member=>{
  const quote=quotes.get(member.id), shard=bySymbol.get(member.id)?.quote;
  const fallback=shard?.date===date ? shard : undefined;
  const price=quote?.close??fallback?.close;
  if(!finite(price)||price<=0) return {...member,price:null,priceDate:null,change:null,changePct:null};
  // The normalized dashboard calls this field pct. Reuse the official reference
  // when a publication contains only the price change or previous close.
  const official=quote && !quote.changeComparisonOnly && quote.close===price ? quote : undefined;
  const previousClose=official?.previousClose??(finite(official?.change)?price-official.change:null);
  const values=withDailyChange({close:price,previousClose,change:official?.change,changePct:official?.pct});
  const change=finite(values.change)?values.change:null;
  const changePct=finite(values.changePct)?values.changePct:
   fallback?.close===price && finite(fallback.pct)?fallback.pct:null;
  return {...member,price,priceDate:date,change,changePct};
 });
}
