import {institutionalPeriods as verifiedPeriods} from './institutional-periods';
import {officialTradingCalendar,observedOfficialInstitutional} from './official-institutional-page';
/** Official read-through enrichment. Public data only; never persists history, quotas or snapshots. */
import {officialPublicRead} from './official-public-read';
import {officialValuationMetrics,disclosureDate} from './fundamental-normalization';
import {revenueSeries,parseMopsRevenue,historicalRevenueMonths,revenueTrends} from './revenue-history';
import {normalizeTwseDay} from './institutional-market-history';
import {analyzeFlow} from './flow-analysis';
import {validateDataset} from './dataset-validation';
import {latestCompletedDate} from './data-integrity';
const code=(e:unknown)=>e instanceof Error&&/^[A-Z][A-Z0-9_]+$/.test(e.message)?e.message:'OFFICIAL_ANALYSIS_SOURCE_UNAVAILABLE';
const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'});
function node(kind:string,value:any,source:string,date:string|null,errorReason:string|null=null){const validation=validateDataset(kind as any,value);return {value,source,dataDate:date,status:validation.valid?'ready':'unavailable',stale:false,fallbackUsed:false,errorReason,validation};}
export function normalizeOnlineRevenue(raw:any,symbol:string,source:string){
 if(!Array.isArray(raw)||raw.length>3000)throw Error('OFFICIAL_REVENUE_SCHEMA_INVALID');const matches=raw.filter(r=>String(r['公司代號'])===symbol);if(matches.length!==1)throw Error('OFFICIAL_REVENUE_SYMBOL_MISSING_OR_DUPLICATED');const r=matches[0],asOf=disclosureDate(r['出表日期']);
 if(!asOf||asOf>today())throw Error('OFFICIAL_REVENUE_ASOF_INVALID');const rows=revenueSeries([{...r,symbol,source,fetchedAt:new Date().toISOString()}]);if(rows.length!==1)throw Error('OFFICIAL_REVENUE_PERIOD_OR_VALUE_INVALID');
 const number=(x:any)=>x==null||String(x).trim()===''?null:Number(String(x).replaceAll(',',''));const cumulative=number(r['累計營業收入-當月累計營收']),priorCumulative=number(r['累計營業收入-去年累計營收']);
 return {...rows[0],asOfDate:asOf,announcementDate:null,reportedYoy:number(r['營業收入-去年同月增減(%)']),reportedMom:number(r['營業收入-上月比較增減(%)']),cumulativeRevenue:cumulative!==null&&Number.isFinite(cumulative)&&cumulative>=0?cumulative*1000:null,cumulativeYoy:cumulative!==null&&priorCumulative!==null&&priorCumulative>0?(cumulative/priorCumulative-1)*100:null};
}
const monthReports=new Map<string,{at:number;rows:any[];errorCode:string|null}>();
export async function onlineRevenue(symbol:string,market:string,retained:any[]=[]){
 const source=market==='上櫃'?'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O':'https://openapi.twse.com.tw/v1/opendata/t187ap05_L';
 const months=historicalRevenueMonths(new Date(),24),observed:any[]=[];let latestRow:any=null;const errors:any[]=[];
 // Latest report and archives are independent. Missing/newly corrected months never become zero.
 const latest=officialPublicRead(source).then((raw:any)=>latestRow=normalizeOnlineRevenue(raw,symbol,source)).catch((e:unknown)=>errors.push({dataset:'latest',errorCode:code(e)}));
 const deadline=Date.now()+4500;let next=0;const scope=market+':';const batch=months.filter(month=>{const hit=monthReports.get(scope+month);return !hit||Date.now()-hit.at>(hit.errorCode?60000:900000);}).slice(0,4);
 const workers=Array.from({length:2},async()=>{while(next<batch.length&&Date.now()<deadline){const month=batch[next++],[y,m]=month.split('-').map(Number),url=`https://mopsov.twse.com.tw/nas/t21/${market==='上櫃'?'otc':'sii'}/t21sc03_${y-1911}_${m}_0.html`;try{const html=await officialPublicRead(url,'html',Math.min(1800,Math.max(50,deadline-Date.now())));const plain=html.replace(/<[^>]*>/g,' ');if(!/(\d{3,4})年\s*(\d{1,2})月/.test(plain))throw Error('MOPS_REVENUE_MONTH_UNVERIFIED');const parsed=parseMopsRevenue(html,month).map(r=>({...r,source:url,fetchedAt:new Date().toISOString()}));if(monthReports.size>=48&&!monthReports.has(scope+month))monthReports.delete(monthReports.keys().next().value!);monthReports.set(scope+month,{at:Date.now(),rows:parsed,errorCode:null});const row=parsed.find(r=>r.symbol===symbol);if(!row)throw Error('MOPS_REVENUE_SYMBOL_UNAVAILABLE');observed.push({...row,source:url,fetchedAt:new Date().toISOString()});}catch(e){monthReports.set(scope+month,{at:Date.now(),rows:[],errorCode:code(e)});errors.push({month,errorCode:code(e)});}}});
 await Promise.all([latest,...workers]);for(const month of months){const report=monthReports.get(scope+month);if(report&&!report.errorCode&&Date.now()-report.at<900000){const row=report.rows.find(r=>r.symbol===symbol);if(row)observed.push(row);}}const combined=new Map<string,any>();for(const r of retained)if(r?.source&&r?.fetchedAt)combined.set(r.month||r.yearMonth,r);for(const r of observed)combined.set(r.month,r);if(latestRow)combined.set(latestRow.month,latestRow);
 const rows=revenueSeries([...combined.values()]).slice(-24).map(r=>{const evidence=combined.get(r.month);return {...r,asOfDate:evidence?.asOfDate||null,announcementDate:null,cumulativeRevenue:evidence?.cumulativeRevenue??null,cumulativeYoy:evidence?.cumulativeYoy??null,yoy:r.yoy??(Number.isFinite(evidence?.reportedYoy)?evidence.reportedYoy:null),mom:r.mom??(Number.isFinite(evidence?.reportedMom)?evidence.reportedMom:null)};});const missingMonths=months.filter(m=>!rows.some(r=>r.month===m));
 return {rows,...revenueTrends(rows),missingMonths,errors,status:missingMonths.length?'partial':'complete',latestMonth:rows.at(-1)?.month||null,source,persisted:false};
}
export async function onlineValuation(symbol:string,market:string){
 const source=market==='上櫃'?'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_peratio_analysis':'https://www.twse.com.tw/rwd/zh/afterTrading/BWIBBU_d?selectType=ALL&response=json';const raw=await officialPublicRead(source);
 let rows:any[],date:string|null;
 if(market==='上櫃'){if(!Array.isArray(raw))throw Error('OFFICIAL_VALUATION_SCHEMA_INVALID');rows=raw;date=null;}else{date=disclosureDate(raw.date);if(raw.stat!=='OK'||!date||date>latestCompletedDate()||!Array.isArray(raw.fields)||!Array.isArray(raw.data))throw Error('OFFICIAL_VALUATION_DATE_OR_SCHEMA_INVALID');rows=raw.data.map((r:any[])=>({...Object.fromEntries(raw.fields.map((k:string,i:number)=>[k,r[i]])),Date:date}));}
 const matches=rows.filter(r=>String(r['證券代號']||r.SecuritiesCompanyCode||r.Code)===symbol);if(matches.length!==1)throw Error('OFFICIAL_VALUATION_SYMBOL_MISSING_OR_DUPLICATED');const row=matches[0],value=officialValuationMetrics(row,source);if(!value)throw Error('OFFICIAL_VALUATION_METRICS_UNAVAILABLE');
 return {...value,reportYearQuarter:row['財報年/季']||null,ttmEps:null,bookValuePerShare:null,announcementDate:null,limitations:['TTM_EPS_NOT_DISCLOSED_IN_DAILY_RATIOS','BOOK_VALUE_NOT_INFERRED_FROM_PRICE_RATIO','REPORT_ANNOUNCEMENT_DATE_NOT_PROVIDED']};
}
export function fiscalReport(raw:any,symbol:string,source:string){
 if(!Array.isArray(raw))throw Error('OFFICIAL_FINANCIAL_SCHEMA_INVALID');const rows=raw.filter(r=>String(r['公司代號'])===symbol);if(rows.length!==1)throw Error('OFFICIAL_FINANCIAL_SYMBOL_MISSING_OR_DUPLICATED');const r=rows[0],year=Number(r['年度'])+(Number(r['年度'])<1911?1911:0),q=Number(r['季別']),eps=Number(r['基本每股盈餘(元)']),asOfDate=disclosureDate(r['出表日期']);
 if(!Number.isInteger(year)||year<2000||![1,2,3,4].includes(q)||r['基本每股盈餘(元)']==null||String(r['基本每股盈餘(元)']).trim()===''||!Number.isFinite(eps)||!asOfDate||asOfDate>today()||`${year}-${String(q*3).padStart(2,'0')}-01`>today())throw Error('OFFICIAL_FINANCIAL_PERIOD_OR_EPS_INVALID');
 return {symbol,period:`${year}-Q${q}`,eps,basis:'fiscal-year-to-date',asOfDate,announcementDate:null,source,ttmEps:null,quarterOnlyEps:q===1?eps:null,errorReason:'FOUR_QUARTERS_AND_ACTUAL_ANNOUNCEMENT_DATE_NOT_AVAILABLE'};
}
export async function onlineFinancial(symbol:string,market:string){const source=market==='上櫃'?'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap14_O':'https://openapi.twse.com.tw/v1/opendata/t187ap14_L';return fiscalReport(await officialPublicRead(source),symbol,source);}
const observedHistory=new Map<string,{at:number;days:any[];calendarDates:string[]}>();
const days=new Map<string,{until:number;task:Promise<any>}>();
async function datedInstitutional(date:string){const hit=days.get(date);if(hit&&hit.until>Date.now())return hit.task;const task=officialPublicRead(`https://www.twse.com.tw/rwd/zh/fund/T86?date=${date.replaceAll('-','')}&selectType=ALLBUT0999&response=json`,'json',1800).then((raw:any)=>{if(String(raw?.date)!==date.replaceAll('-',''))throw Error('OFFICIAL_INSTITUTIONAL_DATE_MISMATCH');if(raw?.stat==='很抱歉，沒有符合條件的資料!'&&(!raw.data||raw.data.length===0))return {date,closed:true,rows:[]};return {...normalizeTwseDay(date,raw),date,closed:false};});if(days.size>=90)days.delete(days.keys().next().value!);days.set(date,{until:Date.now()+900000,task});return task;}
export async function onlineInstitutionalHistory(symbol:string,market:string,latest:string,retained:any[]=[],calendar:string[]=[]){
 if(market!=='上市')return {days:retained,calendarDates:calendar,errors:[{errorCode:'TPEX_DATED_INSTITUTIONAL_SOURCE_UNAVAILABLE'}],complete:false};
 retained=[...retained,...observedOfficialInstitutional(symbol,latest)];
 const scope=market+':'+symbol,old=observedHistory.get(scope);if(old&&Date.now()-old.at<900000){retained=[...old.days,...retained];calendar=[...old.calendarDates,...calendar];}
 const byDate=new Map(retained.filter(d=>d.source&&d.date<=latest).map(d=>[d.date,d])),observed=new Set(calendar.filter(d=>d<=latest)),missingDates:string[]=[],errors:any[]=[];
 // Four full-market official days per request maximum; shared date cache across stocks.
 const verifiedCalendar=await officialTradingCalendar(latest),wanted=[...verifiedCalendar.dates].reverse();
 const batch=wanted.filter(d=>!byDate.has(d)).slice(0,4);let next=0;await Promise.all(Array.from({length:2},async()=>{while(next<batch.length){const date=batch[next++];try{const day=await datedInstitutional(date);if(day.closed)return;observed.add(date);const row=day.rows.find((r:any)=>r.id===symbol);if(row)byDate.set(date,{...row,source:'TWSE T86',fetchedAt:day.fetchedAt});else missingDates.push(date);}catch(e){errors.push({date,errorCode:code(e)});}}}));
 const history=[...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date)).slice(-60);if(observedHistory.size>=16&&!observedHistory.has(scope))observedHistory.delete(observedHistory.keys().next().value!);observedHistory.set(scope,{at:Date.now(),days:history,calendarDates:[...observed].sort()});return {days:history,calendarDates:verifiedCalendar.dates,calendarVerified:true,errors,missingDates,complete:verifiedCalendar.dates.every(d=>history.some(r=>r.date===d)),windows:verifiedPeriods(history,verifiedCalendar.dates,latest,true),persisted:false};
}
export async function enrichOfficialAnalysis(detail:any){
 const symbol=detail.id,market=detail.market,errors:any[]=[];const ds={...detail.datasets};
 const jobs=await Promise.allSettled([onlineRevenue(symbol,market,detail.revenueHistory||[]),onlineValuation(symbol,market),onlineFinancial(symbol,market),onlineInstitutionalHistory(symbol,market,detail.latestQuoteDate||detail.latestPriceDate||detail.bars.at(-1).date,detail.institutionalHistory||[],detail.institutionalCalendar||[])]);
 let result={...detail,datasets:ds};
 jobs.forEach((r,i)=>{if(r.status==='rejected'){errors.push({dataset:['revenue','valuation','financial','institutional'][i],errorCode:code(r.reason)});return;}const value=r.value as any;if(value?.errors?.length)errors.push(...value.errors.map((e:any)=>({...e,dataset:['revenue','valuation','financial','institutional'][i]})));
  if(i===0&&value.rows.length){ds.revenue=node('revenue',value,value.source,value.latestMonth,value.status==='partial'?'OFFICIAL_REVENUE_HISTORY_PARTIAL':null);result={...result,revenue:value.rows,revenueHistory:value.rows,revenueMonth:value.latestMonth,revenueTrends:revenueTrends(value.rows)};}
  if(i===1){const date=value.pe?.dataDate||value.pb?.dataDate;if(!ds.valuation?.dataDate||date>=ds.valuation.dataDate){const merged={...ds.valuation?.value,...value};ds.valuation=node('valuation',merged,value.pe?.source||value.pb?.source,date);result={...result,valuation:merged,valuationDate:date,per:{date,PER:value.pe?.value,PBR:value.pb?.value,dividend_yield:value.yield?.value}};}}
  if(i===2)result.financialReport=value;
  if(i===3&&value.days.length){const last=value.days.at(-1).date,source='TWSE T86 official observed days';ds.institutional=node('institutional',{...ds.institutional?.value,...value,historyDays:value.days.length,unit:'shares'},source,last,'INSTITUTIONAL_HISTORY_PARTIAL');result={...result,institutionalHistory:value.days,institutionalCalendar:value.calendarDates,institutionalHistoryDays:value.days.length,institutionalDataDate:last,institutionalDate:last,flowAnalysis:analyzeFlow(detail.bars,[],source,new Date(),value.days,value.calendarVerified?value.calendarDates:[])};}
 });
 result.officialEnrichment={errors,persisted:false};console.info(JSON.stringify({event:'official_analysis_enriched',symbol,revenueMonths:result.revenueHistory?.length||0,revenueMonth:result.revenueMonth||null,valuationDate:result.valuationDate||null,financialPeriod:result.financialReport?.period||null,institutionalDays:result.institutionalHistoryDays||0,errorCount:errors.length,errors:errors.slice(0,5),persisted:false}));return result;
}
/** Existing data-status consumer warms only the latest official public tables, never archive backfill. */
export async function officialAnalysisStatus(){
 return Promise.all((['上市','上櫃'] as const).flatMap(market=>{const symbol=market==='上市'?'2330':'3131';return ['revenue','valuation','financial'].map(async dataset=>{const start=Date.now();try{let value:any,date:string|null=null,source:string,count:number|null=null;
  if(dataset==='revenue'){source=market==='上市'?'https://openapi.twse.com.tw/v1/opendata/t187ap05_L':'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O';const raw=await officialPublicRead(source);value=normalizeOnlineRevenue(raw,symbol,source);count=raw.length;date=value.month;}
  else if(dataset==='valuation'){value=await onlineValuation(symbol,market);source=value.pe?.source||value.pb?.source;date=value.pe?.dataDate||value.pb?.dataDate;}
  else{value=await onlineFinancial(symbol,market);source=value.source;date=value.period;}
  const state={dataset,market,source,dataDate:date,status:'verified',httpStatus:200,recordCount:count,sampleSymbol:symbol,sampleValue:dataset==='revenue'?value.revenue:dataset==='valuation'?{pe:value.pe?.value,pb:value.pb?.value}:value.eps,basis:dataset==='financial'?'fiscal-year-to-date':null,announcementDate:null,persisted:false};console.info(JSON.stringify({event:'official_analysis_status',...state,wallMs:Date.now()-start}));return state;
 }catch(e){const state={dataset,market,status:'unavailable',errorCode:code(e),httpStatus:Number(code(e).match(/HTTP_(\d{3})/)?.[1])||null,dataDate:null,persisted:false};console.warn(JSON.stringify({event:'official_analysis_status',...state,wallMs:Date.now()-start}));return state;}});}));
}
