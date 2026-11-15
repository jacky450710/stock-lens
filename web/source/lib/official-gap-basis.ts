import {dailyGaps} from './daily-gaps';
import {officialTradingCalendar} from './official-institutional-page';
import {officialPublicRead} from './official-public-read';
import {parseOfficialPriceMonth} from './official-price-history';
const entries=new Map<string,{at:number;task:Promise<any>}>();
/** Read-only enrichment of existing OHLC, never replacement or inferred adjustments.
 * An official dated price change must reconcile to the preceding official session.
 */
export async function officialGapBasis(data:any){
 const bars=data.bars||[],through=bars.at(-1)?.date;if(!bars.length||!through)return data;
 const key=data.market+':'+data.id+':'+through,hit=entries.get(key);let task=hit&&Date.now()-hit.at<300000?hit.task:null;
 if(!task){task=(async()=>{
  const calendar=await officialTradingCalendar(through),end=new Date(through+'T00:00:00Z');
  const months=Array.from({length:2},(_,i)=>new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth()-i,1)).toISOString().slice(0,10));
  const monthly=await Promise.allSettled(months.map(async month=>{
   const url=new URL(data.market==='上櫃'?'https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingStock':'https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY');
   url.search=new URLSearchParams(data.market==='上櫃'?{date:month.replaceAll('-','/'),code:data.id,response:'json'}:{date:month.replaceAll('-',''),stockNo:data.id,response:'json'}).toString();
   const raw=await officialPublicRead(url.toString(),'json',2500),declared=String(raw.code||raw.stockNo||''),title=String(raw.title||raw.tables?.[0]?.title||'');
   if(!/^(?:OK|ok)$/.test(raw.stat)||!(declared===data.id||new RegExp('(?:^|[^0-9])'+data.id+'(?:[^0-9]|$)').test(title)))throw Error('GAP_HISTORY_IDENTITY_INVALID');
   const table=raw.tables?.find((t:any)=>t.fields?.includes('日期'))||raw,parsed=parseOfficialPriceMonth(raw,month.slice(0,7),data.market);
   if(!Array.isArray(table.data)||table.data.length>31||parsed.length!==table.data.length)throw Error('GAP_HISTORY_ROW_LOSS');return parsed;
  }));
  const rows=monthly.flatMap(r=>r.status==='fulfilled'?r.value:[]).filter(r=>r.date<=through).sort((a,b)=>a.date.localeCompare(b.date));
  if(!rows.length)throw Error('GAP_HISTORY_UNAVAILABLE');
  if(new Set(rows.map(r=>r.date)).size!==rows.length)throw Error('GAP_HISTORY_DUPLICATE_DATE');
  return {calendar,rows};
 })();entries.set(key,{at:Date.now(),task});while(entries.size>16)entries.delete(entries.keys().next().value!);}
 try{
  const {calendar,rows}=await task,byDate=new Map<string,any>(rows.map((r:any)=>[r.date,r]));
  const verified=bars.map((bar:any)=>{
   const official=byDate.get(bar.date),i=calendar.dates.indexOf(bar.date),previousDate=calendar.dates[i-1],previous=byDate.get(previousDate);
   if(!official||!previous||i<=0||!['open','high','low','close','volume'].every(k=>official[k]===bar[k])||!Number.isFinite(official.providerChange)||Math.abs(official.close-previous.close-official.providerChange)>1e-6)return bar;
   return {...bar,providerChange:official.providerChange,previousClose:previous.close,previousTradeDate:previousDate,previousSource:official.source,referenceSessionVerified:true,gapPriceBasis:{verified:true,mode:'raw',date:bar.date,source:official.source,corporateAction:'clear'}};
  });
  const model=dailyGaps(verified,{calendar:calendar.dates,actions:data.adjustmentActions||[],price:data.latestOfficialQuote?.price||verified.at(-1)?.close});
  console.info(JSON.stringify({event:'official_gap_basis',symbol:data.id,through,calendarSessions:calendar.dates.length,verifiedReferences:verified.filter((r:any)=>r.referenceSessionVerified).length,trackingUnverified:model.unverified.filter(g=>g.formationVerified&&!g.trackingVerified).length,openGaps:model.gaps.filter(g=>g.status!=='filled').slice(-6).map(g=>({date:g.date,lower:g.lower,upper:g.upper,status:g.status,position:g.position})),unverifiedGaps:model.unverified.filter(g=>g.status!=='filled').length,persisted:false}));
  return {...data,bars:verified,priceCalendar:calendar.dates,gapBasis:{verified:true,through,source:'official monthly price change reconciled to official previous session',persisted:false}};
 }catch(e){console.info(JSON.stringify({event:'official_gap_basis_unavailable',symbol:data.id,errorCode:'GAP_OFFICIAL_REFERENCE_UNAVAILABLE',persisted:false}));return {...data,gapBasis:{verified:false,errorCode:'GAP_OFFICIAL_REFERENCE_UNAVAILABLE'}};}
}
