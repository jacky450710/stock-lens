import {readNasHotHistoryMarket,readNasHotHistoryPage,readNasHotHistoryStock,readNasMaCrossMarket,readNasMaCrossPage} from './nas-daily-prices';
import {freshTwseCorrections} from './official-institutional-page';
import {isIndexScreen} from './index-tape';
import {readIndexChart} from './index-chart-source';
import {readMarketChips} from './nas-daily-prices';
import {readNasFinancialReports,readNasFinancialSummary,readNasFinancialStock} from './nas-financial-reports';
import {financialMarketReports} from './official-financial-reports';
import {dashboardMarketSeed} from './today-market-seed';
import {OFFICIAL_INDUSTRIES} from './industry-classification';
import {profiles} from './data/official-fundamentals-snapshot.json';
import {indexBenchmark} from './today-market-summary';
import {refreshPremarket} from './premarket-live';
import {r2MinuteScreen,r2PublishedIntraday} from './r2-intraday-reader';
import {readR2ScreenHistory} from './r2-screen-history';
import {parseOfficialCsv,officialValuationTable} from './official-market-fundamentals';
import {officialPublicRead} from './official-public-read';
import {officialRevenueReport} from './official-revenue-page';
import {revenueSeries} from './revenue-series';
import {readNasTodayMarket,readNasPremarket,readNasDailyTechnicals} from './nas-market-snapshot';
import {disclosureDate} from './fundamental-normalization';
import {latestCompletedDate,validDate} from './data-integrity';
import {batchMemo,dashboardMemo,readBatchJson,wholeMarketDay,screenError} from './screen-market-source';
import {hotTrendSymbols,type HotTrendRow} from './hot-stock-ranking';
import type {ScreenMetric} from './smart-stock-screen';
const number=(v:any)=>v==null||String(v).trim()===''||/^--+$/.test(String(v))?null:Number.isFinite(Number(String(v).replace(/,/g,'')))?Number(String(v).replace(/,/g,'')):null;
const iso=(v:any)=>validDate(String(v))?String(v):disclosureDate(v)||undefined;
const ordinary=(r:any)=>String(r['公司代號']??r.SecuritiesCompanyCode??r['證券代號']??r.Code??r.CompanyCode??r.symbol??'').trim();
export function parseScreenValuations(raw:any,market:ScreenMetric['market']):ScreenMetric[]{if(!Array.isArray(raw))throw Error('SCREEN_VALUATION_SCHEMA');return raw.filter(r=>/^[1-9]\d{3}$/.test(ordinary(r))).map(r=>({symbol:ordinary(r),market,pe:number(r.PEratio??r.PriceEarningRatio??r.PER??r['本益比']),pb:number(r.PBratio??r.PriceBookRatio??r.PBR??r['股價淨值比']),yield:number(r.DividendYield??r.YieldRatio??r['殖利率(%)']??r['殖利率']),valuationDate:iso(r.Date??r.TradingDate??r['日期'])}));}
export function parseScreenRevenues(raw:any,market:ScreenMetric['market']):ScreenMetric[]{if(!Array.isArray(raw))throw Error('SCREEN_REVENUE_SCHEMA');return raw.flatMap(r=>{const symbol=ordinary(r);if(!/^[1-9]\d{3}$/.test(symbol))return [];const row=revenueSeries([{...r,symbol}]).at(-1);return row?[{symbol,market,yoy:row.yoy,mom:row.mom,revenue:row.revenue,revenueMonth:row.month}]:[];});}
export function parseScreenAverages(raw:any):ScreenMetric[]{if(!Array.isArray(raw))throw Error('SCREEN_AVERAGE_SCHEMA');return raw.filter(r=>/^[1-9]\d{3}$/.test(ordinary(r))).map(r=>({symbol:ordinary(r),market:'TWSE' as const,monthlyAverage:number(r.MonthlyAveragePrice),monthlyAverageDate:iso(r.Date)}));}
async function table(kind:'valuation'|'revenue'|'average',market:'TWSE'|'TPEx'){
 if(kind==='valuation'&&market==='TPEx'){
  return dashboardMemo('tpex-valuation:'+latestCompletedDate(),600,async()=>{
   const rows=await officialValuationTable('上櫃');
   return rows.map(({symbol,metrics,dataDate}):ScreenMetric=>({
    market,symbol,valuationDate:dataDate,pe:metrics.pe.value,pb:metrics.pb.value,yield:metrics.yield.value
   }));
  },rows=>rows.length>0&&rows.every(r=>r.valuationDate===latestCompletedDate()));
 }
 const url=kind==='valuation'?'https://openapi.twse.com.tw/v1/exchangeReport/BWIBBU_ALL':kind==='average'?'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_AVG_ALL':market==='TWSE'?'https://openapi.twse.com.tw/v1/opendata/t187ap05_L':'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O';return batchMemo(kind+':'+market+':'+latestCompletedDate(),async()=>{let raw;try{raw=await readBatchJson(url);}catch(e){if(kind!=='revenue')throw e;raw=parseOfficialCsv(await officialPublicRead(`https://mopsfin.twse.com.tw/opendata/t187ap05_${market==='TWSE'?'L':'O'}.csv`,'csv'));}return kind==='valuation'?parseScreenValuations(raw,market):kind==='revenue'?parseScreenRevenues(raw,market):parseScreenAverages(raw);},v=>Array.isArray(v)&&v.length>0);}
/** The browser already has OHLC from the dashboard snapshot. Only fetch missing batch metrics here. */
export async function smartScreenOverview(){
 const work=[['valuation','TWSE'],['valuation','TPEx'],['revenue','TWSE'],['revenue','TPEx'],['average','TWSE']] as const;
 const results=await Promise.allSettled(work.map(([kind,market])=>table(kind,market)));
 const records=new Map<string,ScreenMetric>(),errors=[];
 for(const [index,result] of results.entries()){
  const [dataset,market]=work[index];
  if(result.status==='rejected'){errors.push({dataset,market,errorCode:screenError(result.reason)});continue;}
  for(const row of result.value){
   const key=row.market+':'+row.symbol;
   records.set(key,{...records.get(key),...row});
  }
 }
 return {kind:'overview',asOf:latestCompletedDate(),records:[...records.values()],errors};
}
export const smartScreenFundamentals=smartScreenOverview;
export async function smartScreenTechnical(dates:string){const days:any[]=[],errors:any[]=[];await Promise.all(dates.split(',').flatMap(date=>(['TWSE','TPEx'] as const).map(async market=>{try{days.push(await wholeMarketDay(market,date));}catch(e){errors.push({market,date,errorCode:screenError(e)});}})));return {kind:'technical',asOf:latestCompletedDate(),days,records:[],errors};}
export async function smartScreenRevenue(months:string,exchange=''){const records:any[]=[],errors:any[]=[];await Promise.all(months.split(',').flatMap(month=>(['TWSE','TPEx'] as const).filter(m=>!exchange||exchange===m).map(async market=>{try{const rows=await officialRevenueReport(market==='TWSE'?'上市':'上櫃',month);for(const r of rows)if(/^[1-9]\d{3}$/.test(r.symbol))records.push({symbol:r.symbol,market,month:r.month,revenue:r.revenue});}catch(e){errors.push({market,month,errorCode:screenError(e)});}})));return {kind:'revenue-history',asOf:latestCompletedDate(),revenues:records,records:[],errors};}
async function smartScreenFinancials(market:'TWSE'|'TPEx',refresh:boolean){
 const summary=await readNasFinancialSummary(refresh);
 const recordsForMarket=summary?.records.filter(row=>row.market===market);
 if(summary&&recordsForMarket?.length)return {asOf:summary.generatedAt.slice(0,10),market,records:recordsForMarket,generationId:summary.generationId,revenueSummary:true};
 const publication=await readNasFinancialReports(refresh);
 const published=publication?[...publication.reports.values()].filter(row=>row.market===market):[];
 const rows=published.length?published:await financialMarketReports(market);
 const records=rows.map(({symbol,name,market,period,changes,comparison,threeRatesUp,rates,cumulativeEps,quarterEps})=>(
  {symbol,name,market,period,changes,comparison,threeRatesUp,rates,cumulativeEps,quarterEps}
 ));
 return {asOf:published.length?publication!.generatedAt.slice(0,10):null,market,records,generationId:published.length?publication!.generationId:null};
}
const screenIndustries=Object.fromEntries([
 ...profiles['上市'].map(row=>['TWSE:'+row['公司代號'],row['產業別']]),
 ...profiles['上櫃'].map(row=>['TPEx:'+row.SecuritiesCompanyCode,row.SecuritiesIndustryCode]),
].flatMap(([key,code])=>{
 const label=OFFICIAL_INDUSTRIES[String(code??'').trim().padStart(2,'0')];
 return label?[[key,label]]:[];
}));
async function readHotStockTrends(symbols:string,date:string){
 const items=hotTrendSymbols(symbols);
 if(!items||!validDate(date))throw Error('MARKET_READER_REQUEST_INVALID');
 const records=await Promise.all(items.map(async ({market,symbol}):Promise<HotTrendRow>=>{
  const retainedIndustry=screenIndustries[market+':'+symbol];
  const [minutes,daily,company]=await Promise.all([
   r2PublishedIntraday(symbol,market,15,false,date).catch(()=>null),
   readNasHotHistoryStock(symbol,market,date).catch(()=>null),
   retainedIndustry?null:readNasFinancialStock(symbol,market,false,0).catch(()=>null),
  ]);
  const prices=minutes?.dataDate===date?minutes.bars
   .filter((bar:{tradeDate:string;provisional:boolean})=>bar.tradeDate===date&&!bar.provisional)
   .map((bar:{close:number})=>bar.close):[];
  const code=company?.companyProfile?.industryCode?.trim().padStart(2,'0')||'';
  return {market,symbol,prices,daily,industry:retainedIndustry||OFFICIAL_INDUSTRIES[code]||null};
 }));
 return {kind:'hot-trends',asOf:date,records};
}
export async function smartScreenRead(screen:string,dates='',months='',window:5|21|60=21,fresh=false,cursor?:string,generation='',financialMarket='',symbols=''){if(screen==='hot-trends')return readHotStockTrends(symbols,dates);if(screen==='hot-history-market')return readNasHotHistoryMarket(fresh);if(screen==='hot-history')return readNasHotHistoryPage(cursor,generation,fresh);if(screen==='ma-cross-market')return readNasMaCrossMarket(fresh);if(screen==='ma-cross')return readNasMaCrossPage(cursor,generation,fresh);
 if(isIndexScreen(screen))return readIndexChart(screen,fresh&&screen.endsWith('-tape'));
 if(screen==='t86'){
  const rows=await freshTwseCorrections(dates);
  return {asOf:dates,records:[...rows.values()].map(({symbol,date,foreign,trust,dealer,total,fetchedAt})=>
   ({symbol,date,foreign,trust,dealer,total,fetchedAt,market:'上市',source:'TWSE T86',unit:'shares'}))};
 }
 if(screen==='financial-backup'){
  const market=financialMarket==='TPEx'?'TPEx':'TWSE';
  const rows=await financialMarketReports(market);
  return {market,asOf:latestCompletedDate(),records:rows.map(({market,symbol,name,period,comparison,changes,threeRatesUp,rates,quarterEps,cumulativeEps})=>
   ({market,symbol,name,period,comparison,changes,threeRatesUp,rates,quarterEps,cumulativeEps}))};
 }
 if(screen==='market-chips')return dashboardMemo(screen,120,()=>readMarketChips(fresh),value=>!!value.report,fresh);
 if(screen==='premarket')return dashboardMemo(screen,60,()=>readNasPremarket(fresh),value=>!!value.report);
 if(screen==='premarket-live')return dashboardMemo(screen,90,refreshPremarket,value=>!!value.report&&(value.r2Available||value.report.updatedQuotes>0||!!value.report.night));
 if(screen==='benchmark')return dashboardMemo('benchmark:'+dates,180,async()=>{
 const chips=await dashboardMemo('market-chips',120,()=>readMarketChips(),value=>!!value.report).catch(()=>null);
 const report=chips?.report,published=report?.indices?.TWSE;
 const official=published?.date===dates&&Number.isFinite(published.close)&&published.close>0
  ?{date:dates,close:published.close,changePercent:Number.isFinite(published.change)&&published.close>published.change?100*published.change/(published.close-published.change):null}:null;
 const history=Array.isArray(report?.indexDaily?.TWSE)?report.indexDaily.TWSE:[];
 return {asOf:dates,benchmark:await indexBenchmark(dates,official,history)};
},value=>!!value.benchmark);return screen==='financials'?smartScreenFinancials(financialMarket==='TPEx'?'TPEx':'TWSE',fresh):screen==='market'?readNasTodayMarket(fresh).then(market=>({snapshot:dashboardMarketSeed(market),index:market.index,asOf:market.dataDate})):screen==='daily'?readNasDailyTechnicals(fresh).then(result=>({...result,industries:screenIndustries})):screen==='minutes'?r2MinuteScreen(fresh,cursor,generation):screen==='history'?readR2ScreenHistory(window,fresh):screen==='technical'?smartScreenTechnical(dates):screen==='revenue-history'?smartScreenRevenue(months,financialMarket):smartScreenOverview();}
