import {dashboardBaseline,dashboardPriceDates} from './today-settlement';
import {fundSectorDefinitions,type FundDay} from './fund-sector-model';
import type {TodaySnapshot,TodayStock} from './today-dashboard-model';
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
