import type {TodaySnapshot,TodayStock} from './today-dashboard-model';
import {analyzeFlow} from './flow-analysis';
/** The already admitted public R2 shard is the presentation authority, independent of K-line arrival. */
export function sharedStockInstitutional(input:any,symbol:string,snapshot:TodaySnapshot|null,stocks:TodayStock[]){
 const quote=snapshot?.quotes.find(q=>q.symbol===symbol),market=quote?.market||stocks.find(s=>s.symbol===symbol)?.market;
 const stock=stocks.find(s=>s.symbol===symbol&&s.market===market);if(!stock?.days.length)return input;
 const base=input?.id===symbol?input:{id:symbol,name:quote?.name||stock.name||symbol,market:market==='TPEx'?'上櫃':'上市',bars:[]},chineseMarket=market==='TPEx'?'上櫃':'上市',source='NAS R2 共用分片快取',days=[...new Map(stock.days.filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d.date)&&[d.foreign,d.trust,d.dealer,d.total].every(Number.isFinite)).map(d=>[d.date,{...d,id:symbol,market:chineseMarket,source,unit:'shares'}])).values()].sort((a,b)=>a.date.localeCompare(b.date));if(!days.length)return input;
 const date=days.at(-1)!.date,calendar=[...new Set([...(snapshot?.calendar||[]),...days.map(d=>d.date)])].filter(d=>d<=date).sort().slice(-60),missingDates=calendar.filter(d=>!days.some(r=>r.date===d)),complete=calendar.length===60&&missingDates.length===0;
 const value={symbol,market:chineseMarket,days,calendarDates:calendar,historyDays:days.length,missingDates,complete,unit:'shares',calendarVerified:false,cacheGeneration:snapshot?.generationId};
 const flow=analyzeFlow(base.bars||[],[],source,new Date(),days,calendar);
 return {...base,name:quote?.name||base.name,daily:{...base.daily,...(quote?.close!=null?{close:quote.close}:{})},sharedInstitutional:true,institutionalHistory:days,institutionalCalendar:calendar,institutionalDate:date,institutionalDataDate:date,institutionalLastDate:date,institutionalHistoryDays:days.length,resolvedInstitutionalData:{value,source,status:complete?'complete':'partial',dataDate:date},flowAnalysis:{...flow,quoteDate:quote?.date||flow.quoteDate,pct:quote?.pct??flow.pct,ratio:quote?.shares&&quote.date===date&&flow.net!==null?flow.net/quote.shares*100:flow.ratio},providerStatus:{...base.providerStatus,institutional:{source,records:days.length,dataDate:date,generationId:snapshot?.generationId}}};
}
