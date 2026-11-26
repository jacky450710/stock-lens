import {chineseStockName} from './stock-display';
import {withFlowQuote,withNasPreviousClose} from './stock-resolved';
import {nasStockQuote} from './live-market';
import type {TodaySnapshot,TodayStock} from './today-dashboard-model';
import {validateDataset} from './dataset-validation';
import {analyzeFlow} from './flow-analysis';
/** The already admitted public R2 shard is the presentation authority, independent of K-line arrival. */
export function sharedStockInstitutional(input:any,symbol:string,snapshot:TodaySnapshot|null,stocks:TodayStock[]){
 const quote=snapshot?.quotes.find(q=>q.symbol===symbol),market=quote?.market||stocks.find(s=>s.symbol===symbol)?.market;
 const chineseMarket=market==='TPEx'?'上櫃':'上市';
 if(input?.id===symbol&&input.market===chineseMarket&&quote?.previousTradeDate){
  const reference=nasStockQuote(quote,snapshot?.generatedAt);
  const daily=withNasPreviousClose(input.daily,reference),live=withNasPreviousClose(input.quote,reference);
  if(daily!==input.daily||live!==input.quote){
   const observed=input.resolvedQuoteData;
   const resolvedQuoteData=observed?.value===input.daily?{...observed,value:daily}:observed;
   input={...input,quote:live,daily,dailyPrice:daily,resolvedQuoteData,
    ...(input.resolvedDatasets?{resolvedDatasets:{...input.resolvedDatasets,rawPrice:resolvedQuoteData}}:{})};
  }
 }
 const stock=stocks.find(s=>s.symbol===symbol&&s.market===market);if(!stock?.days.length)return input;
 const base=input?.id===symbol?input:{id:symbol,name:quote?.name||stock.name||symbol,market:market==='TPEx'?'上櫃':'上市',bars:[]},source='NAS R2 共用分片快取',days=[...new Map(stock.days.filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d.date)&&[d.foreign,d.trust,d.dealer,d.total].every(Number.isFinite)).map(d=>[d.date,{...d,id:symbol,market:chineseMarket,source,unit:'shares'}])).values()].sort((a,b)=>a.date.localeCompare(b.date));if(!days.length)return input;
 const date=days.at(-1)!.date,calendar=[...new Set([...(snapshot?.calendar||[]),...days.map(d=>d.date)])].filter(d=>d<=date).sort().slice(-60),missingDates=calendar.filter(d=>!days.some(r=>r.date===d)),complete=calendar.length===60&&missingDates.length===0;
 const prior=base.resolvedInstitutionalData?.value;
 if(prior?.days?.length&&(prior.days.at(-1)?.date>date||prior.days.at(-1)?.date===date&&prior.days.length>days.length))return input;
 const officialDate=base.officialInstitutionalReconciledDate;
 const officialRow=base.institutionalHistory?.find((r:any)=>r.date===officialDate&&r.date===date&&r.id===symbol&&r.market===chineseMarket&&r.unit==='shares'&&r.source==='TWSE T86'&&[r.foreign,r.trust,r.dealer,r.total].every(Number.isSafeInteger)&&r.foreign+r.trust+r.dealer===r.total);
 if(officialRow)days.splice(days.length-1,1,officialRow);
 const verified=prior?.calendarVerified===true&&prior.symbol===symbol&&prior.market===chineseMarket&&prior.days?.at(-1)?.date===date&&days.every(d=>prior.days.some((p:any)=>p.date===d.date&&(['foreign','trust','dealer','total'] as const).every(k=>p[k]===d[k])));const actualCalendar=verified?prior.calendarDates:calendar;
 const value={symbol,market:chineseMarket,days,calendarDates:actualCalendar,historyDays:days.length,missingDates:actualCalendar.filter((d:string)=>!days.some(r=>r.date===d)),complete:verified&&complete,unit:'shares',calendarVerified:verified,cacheGeneration:snapshot?.generationId};
 const checked=validateDataset('institutional',value,{symbol,market:chineseMarket}),validation={...checked,complete:checked.valid&&value.complete,reason:checked.valid&&!value.complete?'INSTITUTIONAL_CALENDAR_OR_HISTORY_PARTIAL':checked.reason};
 const resolvedInstitutionalData={value,source,validation,present:true,ratio:checked.ratio,status:value.complete?'complete':'partial',dataDate:date,stale:false,issues:[]};
 const flow=analyzeFlow(base.bars||[],[],officialRow?'TWSE T86 / NAS R2':source,new Date(),days,calendar,base.daily);
 return {...base,name:chineseStockName(symbol,base.name,quote?.name,stock.name),sharedInstitutional:true,institutionalHistory:days,institutionalCalendar:calendar,institutionalDate:date,institutionalDataDate:date,institutionalLastDate:date,institutionalHistoryDays:days.length,datasets:{...base.datasets,institutional:{value,source,validation,dataDate:date}},resolvedInstitutionalData,resolvedDatasets:{...base.resolvedDatasets,institutional:resolvedInstitutionalData},flowAnalysis:withFlowQuote(flow,base.daily,!!base.resolvedQuoteData?.validation?.valid&&!base.resolvedQuoteData.validation.publicationFailed),providerStatus:{...base.providerStatus,institutional:{source,records:days.length,dataDate:date,generationId:snapshot?.generationId}}};
}
