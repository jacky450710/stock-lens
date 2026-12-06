import {rememberMarketGood,lastMarketGood} from './market-last-good';
import {yahooValuation} from './yahoo-valuation-read';
import {officialCompanyProfile,officialValuationTable,parseOfficialCsv,retainedOfficialValuation} from './official-market-fundamentals';
import {marketReaderEnvironment} from './site-mode';
import {nasInstitutional} from './nas-institutional-reader';
import {institutionalHistoryAnchor} from './institutional-history-anchor';
import {personalFinmindAllowed,personalFinmindRows,personalFinmindInstitutional} from './personal-finmind';
import {normalizeFinmindRevenue,normalizeFinmindPer} from './finmind-fundamentals-normalization';
import {retainInstitutionalProgress,readInstitutionalProgress} from './institutional-progress-cache';
import {assertInstitutionalShares} from './institutional-units';
import {institutionalPeriods as verifiedPeriods} from './institutional-periods';
import {officialTradingCalendar,observedOfficialInstitutional,officialInstitutionalPage} from './official-institutional-page';
/** Official read-through enrichment. Public data only; never persists history, quotas or snapshots. */
import {officialPublicRead} from './official-public-read';
import {officialValuationMetrics,hydrateValuation,disclosureDate} from './fundamental-normalization';
import {revenueSeries,parseMopsRevenue,historicalRevenueMonths,revenueTrends} from './revenue-history';
import {analyzeFlow} from './flow-analysis';
import {validateDataset} from './dataset-validation';
import {latestCompletedDate} from './data-integrity';
const code=(e:unknown)=>e instanceof Error&&/^[A-Z][A-Z0-9_]+$/.test(e.message)?e.message:'OFFICIAL_ANALYSIS_SOURCE_UNAVAILABLE';
const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'});
function node(kind:string,value:any,source:string,date:string|null,errorReason:string|null=null){const validation=validateDataset(kind as any,value);return {value,source,dataDate:date,status:validation.valid?'ready':'unavailable',stale:false,fallbackUsed:false,errorReason,validation};}
export function normalizeOnlineRevenue(raw:any,symbol:string,source:string){
 if(!Array.isArray(raw)||raw.length>3000)throw Error('OFFICIAL_REVENUE_SCHEMA_INVALID');const matches=raw.filter(r=>String(r['公司代號'])===symbol);if(matches.length!==1)throw Error('OFFICIAL_REVENUE_SYMBOL_MISSING_OR_DUPLICATED');const r=matches[0],asOf=disclosureDate(r['出表日期']);
 if(!asOf||asOf>today())throw Error('OFFICIAL_REVENUE_ASOF_INVALID');const rows=revenueSeries([{...r,symbol,source,verified:true,fetchedAt:new Date().toISOString()}]);if(rows.length!==1)throw Error('OFFICIAL_REVENUE_PERIOD_OR_VALUE_INVALID');
 const number=(x:any)=>x==null||String(x).trim()===''?null:Number(String(x).replaceAll(',',''));const cumulative=number(r['累計營業收入-當月累計營收']),priorCumulative=number(r['累計營業收入-去年累計營收']);
 return {...rows[0],asOfDate:asOf,announcementDate:null,reportedYoy:number(r['營業收入-去年同月增減(%)']),reportedMom:number(r['營業收入-上月比較增減(%)']),cumulativeRevenue:cumulative!==null&&Number.isFinite(cumulative)&&cumulative>=0?cumulative*1000:null,cumulativeYoy:cumulative!==null&&priorCumulative!==null&&priorCumulative>0?(cumulative/priorCumulative-1)*100:null};
}
const monthReports=new Map<string,{at:number;rows:any[];errorCode:string|null}>();
export async function onlineRevenue(symbol:string,market:string,retained:any[]=[]){
 const source=market==='上櫃'?'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O':'https://openapi.twse.com.tw/v1/opendata/t187ap05_L';
 const months=historicalRevenueMonths(new Date(),24),observed:any[]=[];let latestRow:any=null;const errors:any[]=[];
 // Latest report and archives are independent. Missing/newly corrected months never become zero.
 let latestSource=source;const latest=officialPublicRead(source).catch(async()=>{latestSource=`https://mopsfin.twse.com.tw/opendata/t187ap05_${market==='上櫃'?'O':'L'}.csv`;return parseOfficialCsv(await officialPublicRead(latestSource,'csv'));}).then((raw:any)=>latestRow=normalizeOnlineRevenue(raw,symbol,latestSource)).catch((e:unknown)=>errors.push({dataset:'latest',errorCode:code(e)}));
 const deadline=Date.now()+10000;let next=0,halt=false;const scope=market+':';const batch=months.filter(month=>{const hit=monthReports.get(scope+month);return !hit||Date.now()-hit.at>(hit.errorCode?60000:900000);}).slice(0,24);
 const workers=Array.from({length:3},async()=>{while(!halt&&next<batch.length&&Date.now()<deadline){const month=batch[next++],[y,m]=month.split('-').map(Number),url=`https://mopsov.twse.com.tw/nas/t21/${market==='上櫃'?'otc':'sii'}/t21sc03_${y-1911}_${m}_0.html`;try{const html=await officialPublicRead(url,'html',Math.min(1800,Math.max(50,deadline-Date.now())));const plain=html.replace(/<[^>]*>/g,' ');if(!/(\d{3,4})年\s*(\d{1,2})月/.test(plain))throw Error('MOPS_REVENUE_MONTH_UNVERIFIED');const parsed=parseMopsRevenue(html,month).map(r=>({...r,source:url,verified:true,fetchedAt:new Date().toISOString()}));if(monthReports.size>=48&&!monthReports.has(scope+month))monthReports.delete(monthReports.keys().next().value!);monthReports.set(scope+month,{at:Date.now(),rows:parsed,errorCode:null});const row=parsed.find(r=>r.symbol===symbol);if(!row)throw Error('MOPS_REVENUE_SYMBOL_UNAVAILABLE');observed.push({...row,source:url,verified:true,fetchedAt:new Date().toISOString()});}catch(e){if(/HTTP_429$/.test(code(e)))halt=true;monthReports.set(scope+month,{at:Date.now(),rows:[],errorCode:code(e)});errors.push({month,errorCode:code(e)});}}});
 await Promise.all([latest,...workers]);for(const month of months){const report=monthReports.get(scope+month);if(report&&!report.errorCode&&Date.now()-report.at<900000){const row=report.rows.find(r=>r.symbol===symbol);if(row)observed.push(row);}}const combined=new Map<string,any>();for(const r of retained)if(r?.source&&r?.fetchedAt)combined.set(r.month||r.yearMonth,r);for(const r of observed)combined.set(r.month,r);if(latestRow)combined.set(latestRow.month,latestRow);
 const rows=revenueSeries([...combined.values()]).slice(-24).map(r=>{const evidence=combined.get(r.month);return {...r,asOfDate:evidence?.asOfDate||null,announcementDate:null,cumulativeRevenue:evidence?.cumulativeRevenue??null,cumulativeYoy:evidence?.cumulativeYoy??null,yoy:r.yoy??(Number.isFinite(evidence?.reportedYoy)?evidence.reportedYoy:null),mom:r.mom??(Number.isFinite(evidence?.reportedMom)?evidence.reportedMom:null)};});const missingMonths=months.filter(m=>!rows.some(r=>r.month===m));
 return {rows,...revenueTrends(rows),missingMonths,errors,status:missingMonths.length?'partial':'complete',latestMonth:rows.at(-1)?.month||null,source:latestRow?.source||source,persisted:false};
}
async function officialValuation(symbol:string,market:string){
 const row=(await officialValuationTable(market==='上櫃'?'上櫃':'上市')).find(r=>r.symbol===symbol);if(!row)throw Error('OFFICIAL_VALUATION_SYMBOL_MISSING_OR_DUPLICATED');const value=row.metrics;
 return {...value,reportYearQuarter:row.reportYearQuarter,ttmEps:null,bookValuePerShare:null,announcementDate:null,limitations:['TTM_EPS_NOT_DISCLOSED_IN_DAILY_RATIOS','BOOK_VALUE_NOT_INFERRED_FROM_PRICE_RATIO','REPORT_ANNOUNCEMENT_DATE_NOT_PROVIDED']};
}
/** Metric-by-metric last good values prevent a partial table from erasing valid ratios. */
export async function pagesStockValuation(symbol:string,market:'上市'|'上櫃'){
 const key='fund-stock:valuation:'+(market==='上市'?'TWSE':'TPEx')+':'+symbol;
 const [cached,official]=await Promise.all([
  lastMarketGood(key,(value:any)=>hydrateValuation(value,value?.date)),
  officialValuation(symbol,market).catch(()=>null),
 ]);
 const seed=retainedOfficialValuation(symbol,market),valuation:any={};
 for(const key of ['pe','pb','yield']){
  valuation[key]=[official?.[key],cached?.value?.[key],seed?.[key]]
   .filter(metric=>(Number.isFinite(metric?.value)||key==='pe'&&metric?.notApplicable)&&metric.dataDate)
   .sort((a,b)=>b.dataDate.localeCompare(a.dataDate))[0]||{value:null};
 }
 if(!['pe','pb','yield'].some(key=>Number.isFinite(valuation[key].value)))return onlineValuation(symbol,market,true);
 const date=['pe','pb','yield'].map(key=>valuation[key].dataDate).filter(Boolean).sort().at(-1);
 if(official&&date)await rememberMarketGood(key,{...valuation,date});
 return valuation;
}
export async function onlineValuation(symbol:string,market:string,shared=false){
 try{const value=await officialValuation(symbol,market);if(value.pe?.value>0||value.pe?.notApplicable)return value;try{const vendor=await yahooValuation(symbol,market);return {...value,...vendor,pb:value.pb?.value!=null?value.pb:vendor.pb,yield:value.yield?.value!=null?value.yield:vendor.yield};}catch{return value;}}catch(officialError){
  if(!shared&&personalFinmindAllowed())try{return normalizeFinmindPer(await personalFinmindRows('TaiwanStockPER',symbol,latestCompletedDate()),symbol);}catch{/* Independent read-only valuation evidence is still usable. */}
  try{return await yahooValuation(symbol,market);}catch{/* Keep the latest valid retained official metrics if public vendors fail. */}
  const db=marketReaderEnvironment().DB as {prepare(sql:string):{bind(...values:string[]):{first():Promise<{trade_date:string;payload:string}|null>}}}|undefined;
  const saved=await db?.prepare('SELECT trade_date,payload FROM valuation_snapshots WHERE symbol=? AND trade_date<=? ORDER BY trade_date DESC LIMIT 1').bind(symbol,latestCompletedDate()).first().catch(()=>null);
  if(saved&&disclosureDate(saved.trade_date))try{const value=hydrateValuation(JSON.parse(saved.payload),saved.trade_date);if(value&&validateDataset('valuation',value).valid)return {...value,stale:saved.trade_date<latestCompletedDate(),fallbackUsed:true,ttmEps:null,bookValuePerShare:null,announcementDate:null,reportYearQuarter:null,limitations:['RETAINED_VERIFIED_VALUATION_DATE_IS_NOT_CURRENT']};}catch{/* Corrupt snapshots never replace an unavailable metric. */}
  throw officialError;
 }
}
export async function personalRevenueFallback(symbol:string){try{return normalizeFinmindRevenue(await personalFinmindRows('TaiwanStockMonthRevenue',symbol,latestCompletedDate()),symbol);}catch{return onlineRevenue(symbol,'上櫃');}}
export function fiscalReport(raw:any,symbol:string,source:string){
 if(!Array.isArray(raw))throw Error('OFFICIAL_FINANCIAL_SCHEMA_INVALID');const rows=raw.filter(r=>String(r['公司代號'])===symbol);if(rows.length!==1)throw Error('OFFICIAL_FINANCIAL_SYMBOL_MISSING_OR_DUPLICATED');const r=rows[0],year=Number(r['年度'])+(Number(r['年度'])<1911?1911:0),q=Number(r['季別']),eps=Number(r['基本每股盈餘(元)']),asOfDate=disclosureDate(r['出表日期']);
 if(!Number.isInteger(year)||year<2000||![1,2,3,4].includes(q)||r['基本每股盈餘(元)']==null||String(r['基本每股盈餘(元)']).trim()===''||!Number.isFinite(eps)||!asOfDate||asOfDate>today()||`${year}-${String(q*3).padStart(2,'0')}-01`>today())throw Error('OFFICIAL_FINANCIAL_PERIOD_OR_EPS_INVALID');
 return {symbol,period:`${year}-Q${q}`,eps,basis:'fiscal-year-to-date',asOfDate,announcementDate:null,source,ttmEps:null,quarterOnlyEps:q===1?eps:null,errorReason:'FOUR_QUARTERS_AND_ACTUAL_ANNOUNCEMENT_DATE_NOT_AVAILABLE'};
}
export async function onlineFinancial(symbol:string,market:string){const source=market==='上櫃'?'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap14_O':'https://openapi.twse.com.tw/v1/opendata/t187ap14_L';return fiscalReport(await officialPublicRead(source),symbol,source);}
const observedHistory=new Map<string,{at:number;days:any[];calendarDates:string[]}>();
export async function onlineInstitutionalHistory(symbol:string,market:string,latest:string,retained:any[]=[],calendar:string[]=[],preferPersonal=false){
 const nas=await nasInstitutional(symbol,market).catch(()=>null);if(nas)return {...nas,errors:[],attemptedDates:[]};
 if(!['上市','上櫃'].includes(market))throw Error('INSTITUTIONAL_HISTORY_IDENTITY_INVALID');
 void calendar; // A retained calendar cannot replace the fresh verified official calendar.
 const started=Date.now(),verifiedCalendar=await officialTradingCalendar(latest);latest=verifiedCalendar.through;
 const scope=market+':'+symbol,old=observedHistory.get(scope);
 const candidates=[...(old&&Date.now()-old.at<900000?old.days:[]),...retained,...await readInstitutionalProgress(symbol,market,latest),...observedOfficialInstitutional(symbol,latest)];
 const byDate=new Map<string,(typeof candidates)[number]>();
 for(const row of candidates){if(row.market!==market||row.id!==symbol||!row.source||row.date>latest)continue;assertInstitutionalShares(row);const prior=byDate.get(row.date);if(prior&&['foreign','trust','dealer','total','source','market'].some(k=>prior[k]!==row[k]))throw Error('INSTITUTIONAL_DUPLICATE_DATE_CONFLICT');byDate.set(row.date,row);}
 // A vendor failure must not bypass independently verified progress/retained days.
 let personalFailure:string|null=null;
 if(preferPersonal&&market==='上櫃'&&personalFinmindAllowed())try{
  const rows=await personalFinmindInstitutional(symbol,latest);
  for(const row of rows)if(verifiedCalendar.dates.includes(row.date)){const previous=byDate.get(row.date);if(previous&&(['foreign','trust','dealer','total','market'] as const).some(k=>previous[k]!==row[k]))throw Error('INSTITUTIONAL_DUPLICATE_DATE_CONFLICT');byDate.set(row.date,row);}
 }catch(e){if(e instanceof Error&&e.message==='INSTITUTIONAL_DUPLICATE_DATE_CONFLICT')throw e;personalFailure=code(e);}
 // Three bounded four-date pages at most. Save progress after every page; no
 // browser/background timer and no larger public Reader pagination contract.
 const planned=preferPersonal&&market==='上櫃'&&personalFinmindAllowed()?[]:verifiedCalendar.dates.filter(d=>!byDate.has(d)).slice(-12).reverse(),errors:{date:string;errorCode:string}[]=personalFailure?[{date:latest,errorCode:personalFailure}]:[],attemptedDates:string[]=[];
 for(let offset=0;offset<planned.length;offset+=4){
  if(offset>0&&Date.now()-started>1500)break; // Reserve up to 7s for two 3.5s waves.
  const batch=planned.slice(offset,offset+4),page=await officialInstitutionalPage(symbol,market,latest,undefined,batch);
  attemptedDates.push(...batch);errors.push(...page.errors);for(const row of page.days)byDate.set(row.date,row);
  if(page.errors.some(e=>/TIMEOUT|NETWORK|HTTP_(?:307|500|502|503|504)$/.test(e.errorCode))&&personalFinmindAllowed()){
   try{const rows=await personalFinmindInstitutional(symbol,latest),accepted=rows.filter(r=>r.market===market&&verifiedCalendar.dates.includes(r.date));
    for(const row of accepted){const prior=byDate.get(row.date);if(prior&&(['foreign','trust','dealer','total','market'] as const).some(k=>prior[k]!==row[k]))throw Error('INSTITUTIONAL_DUPLICATE_DATE_CONFLICT');if(!prior)byDate.set(row.date,row);}
    await retainInstitutionalProgress(symbol,market,latest,accepted);break;
   }catch(e){if(e instanceof Error&&e.message==='INSTITUTIONAL_DUPLICATE_DATE_CONFLICT')throw e;errors.push({date:latest,errorCode:code(e)});break;}
  }

  if(page.errors.some(e=>/HTTP_(?:401|403|429)$|RATE_LIMIT|AUTH|REDIRECT|CONTENT_TYPE/.test(e.errorCode)))break;
 }
 const history=verifiedCalendar.dates.flatMap(date=>byDate.has(date)?[byDate.get(date)]:[]),missingDates=verifiedCalendar.dates.filter(d=>!byDate.has(d));
 if(observedHistory.size>=16&&!observedHistory.has(scope))observedHistory.delete(observedHistory.keys().next().value!);
 observedHistory.set(scope,{at:Date.now(),days:history,calendarDates:verifiedCalendar.dates});
 return {days:history,calendarDates:verifiedCalendar.dates,calendarVerified:true,errors,attemptedDates,missingDates,complete:missingDates.length===0,windows:verifiedPeriods(history,verifiedCalendar.dates,latest,true),persisted:false};
}
export async function enrichOfficialAnalysis(detail:any){
 const symbol=detail.id,market=detail.market,errors:any[]=[];const ds={...detail.datasets};
 const personal=market==='上櫃'&&personalFinmindAllowed()&&['finmind-personal','yahoo-personal','mis-personal'].includes(detail.latestOfficialQuote?.provider),latest=institutionalHistoryAnchor(detail)||latestCompletedDate();
 const revenueJob=personal?personalRevenueFallback(symbol):onlineRevenue(symbol,market,detail.revenueHistory||[]),valuationJob=onlineValuation(symbol,market);
 const jobs=await Promise.allSettled([revenueJob,valuationJob,personal?Promise.resolve(null):onlineFinancial(symbol,market),personal?Promise.allSettled([revenueJob,valuationJob]).then(()=>onlineInstitutionalHistory(symbol,market,latest,detail.institutionalHistory||[],detail.institutionalCalendar||[],true)):onlineInstitutionalHistory(symbol,market,latest,detail.institutionalHistory||[],detail.institutionalCalendar||[]),officialCompanyProfile(symbol,market==='上櫃'?'上櫃':'上市')]);
 let result={...detail,datasets:ds};
 jobs.forEach((r,i)=>{if(r.status==='rejected'){errors.push({dataset:['revenue','valuation','financial','institutional','companyProfile'][i],errorCode:code(r.reason)});return;}const value=r.value as any;if(value?.errors?.length)errors.push(...value.errors.map((e:any)=>({...e,dataset:['revenue','valuation','financial','institutional','companyProfile'][i]})));
  if(i===0&&value.rows.length){ds.revenue=node('revenue',value,value.source,value.latestMonth,value.status==='partial'?'OFFICIAL_REVENUE_HISTORY_PARTIAL':null);result={...result,revenue:value.rows,revenueHistory:value.rows,revenueMonth:value.latestMonth,revenueTrends:revenueTrends(value.rows)};}
  if(i===1){const date=value.pe?.dataDate||value.pb?.dataDate;if(!ds.valuation?.dataDate||date>=ds.valuation.dataDate){const merged={...ds.valuation?.value,...value};ds.valuation=node('valuation',merged,value.pe?.source||value.pb?.source,date);result={...result,valuation:merged,valuationDate:date,per:{date,PER:value.pe?.value,PBR:value.pb?.value,dividend_yield:value.yield?.value}};}}
  if(i===2)result.financialReport=value;
  if(i===4){ds.companyProfile={value,source:value.source,dataDate:value.dataDate,status:'ready',validation:{valid:true}};result={...result,company:value,companyProfile:value,industry:value.industry};}
  if(i===3&&value.days.length){const last=value.days.at(-1).date,source=value.days.some((r:{source:string})=>r.source.startsWith('FinMind'))?'官方逐日資料／FinMind（Owner 個人研究備援）':market==='上櫃'?'TPEx official observed days':'TWSE T86 official observed days';ds.institutional=node('institutional',{...ds.institutional?.value,...value,historyDays:value.days.length,unit:'shares'},source,last,value.complete?null:'INSTITUTIONAL_HISTORY_PARTIAL');result={...result,institutionalHistory:value.days,institutionalCalendar:value.calendarDates,institutionalHistoryDays:value.days.length,institutionalDataDate:last,institutionalDate:last,flowAnalysis:analyzeFlow(detail.bars,[],source,new Date(),value.days,value.calendarVerified?value.calendarDates:[])};}
 });
 result.officialEnrichment={errors,persisted:false};console.info(JSON.stringify({event:'official_analysis_enriched',symbol,revenueMonths:result.revenueHistory?.length||0,revenueMonth:result.revenueMonth||null,valuationDate:result.valuationDate||null,financialPeriod:result.financialReport?.period||null,institutionalDays:result.institutionalHistoryDays||0,errorCount:errors.length,errors:errors.slice(0,5),persisted:false}));return result;
}
/** Existing data-status consumer warms only the latest official public tables, never archive backfill. */
export async function officialAnalysisStatus(){
 return Promise.all((['上市','上櫃'] as const).flatMap(market=>{const symbol=market==='上市'?'2330':'3131';return ['revenue','valuation','financial'].map(async dataset=>{const start=Date.now();try{let value:any,date:string|null=null,source:string,count:number|null=null;
  if(dataset==='revenue'){source=market==='上市'?'https://openapi.twse.com.tw/v1/opendata/t187ap05_L':'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O';const raw=await officialPublicRead(source);value=normalizeOnlineRevenue(raw,symbol,source);count=raw.length;date=value.month;}
  else if(dataset==='valuation'){value=await officialValuation(symbol,market);source=value.pe?.source||value.pb?.source;date=value.pe?.dataDate||value.pb?.dataDate;}
  else{value=await onlineFinancial(symbol,market);source=value.source;date=value.period;}
  const state={dataset,market,source,dataDate:date,status:'verified',httpStatus:200,recordCount:count,sampleSymbol:symbol,sampleValue:dataset==='revenue'?value.revenue:dataset==='valuation'?{pe:value.pe?.value,pb:value.pb?.value}:value.eps,basis:dataset==='financial'?'fiscal-year-to-date':null,announcementDate:null,persisted:false};console.info(JSON.stringify({event:'official_analysis_status',...state,wallMs:Date.now()-start}));return state;
 }catch(e){const state={dataset,market,status:'unavailable',errorCode:code(e),httpStatus:Number(code(e).match(/HTTP_(\d{3})/)?.[1])||null,dataDate:null,persisted:false};console.warn(JSON.stringify({event:'official_analysis_status',...state,wallMs:Date.now()-start}));return state;}});}));
}
