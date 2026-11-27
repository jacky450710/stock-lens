import {isIndexScreen} from './index-tape';
import {readIndexChart} from './index-chart-source';
import {readMarketChips} from './nas-daily-prices';
import {readNasFinancialReports,readNasFinancialSummary} from './nas-financial-reports';
import {financialMarketReports} from './official-financial-reports';
import {dashboardMarketSeed} from './today-market-seed';
import {indexBenchmark} from './today-market-summary';
import {refreshPremarket} from './premarket-live';
import {r2MinuteScreen} from './r2-intraday-reader';
import {readR2ScreenHistory} from './r2-screen-history';
import {parseOfficialCsv} from './official-market-fundamentals';
import {officialPublicRead} from './official-public-read';
import {officialRevenueReport} from './official-revenue-page';
import {revenueSeries} from './revenue-series';
import {readNasTodayMarket,readNasPremarket,readNasDailyTechnicals,readNasMarketSnapshot} from './nas-market-snapshot';
import {disclosureDate} from './fundamental-normalization';
import {latestCompletedDate,validDate} from './data-integrity';
import {batchMemo,readBatchJson,wholeMarketDay,screenError} from './screen-market-source';
import type {ScreenMetric} from './smart-stock-screen';
const number=(v:any)=>v==null||String(v).trim()===''||/^--+$/.test(String(v))?null:Number.isFinite(Number(String(v).replace(/,/g,'')))?Number(String(v).replace(/,/g,'')):null;
const iso=(v:any)=>validDate(String(v))?String(v):disclosureDate(v)||undefined;
const ordinary=(r:any)=>String(r['公司代號']??r.SecuritiesCompanyCode??r['證券代號']??r.Code??r.CompanyCode??r.symbol??'').trim();
export function parseScreenValuations(raw:any,market:ScreenMetric['market']):ScreenMetric[]{if(!Array.isArray(raw))throw Error('SCREEN_VALUATION_SCHEMA');return raw.filter(r=>/^[1-9]\d{3}$/.test(ordinary(r))).map(r=>({symbol:ordinary(r),market,pe:number(r.PEratio??r.PriceEarningRatio??r.PER??r['本益比']),pb:number(r.PBratio??r.PriceBookRatio??r.PBR??r['股價淨值比']),yield:number(r.DividendYield??r.YieldRatio??r['殖利率(%)']??r['殖利率']),valuationDate:iso(r.Date??r.TradingDate??r['日期'])}));}
export function parseScreenRevenues(raw:any,market:ScreenMetric['market']):ScreenMetric[]{if(!Array.isArray(raw))throw Error('SCREEN_REVENUE_SCHEMA');return raw.flatMap(r=>{const symbol=ordinary(r);if(!/^[1-9]\d{3}$/.test(symbol))return [];const row=revenueSeries([{...r,symbol}]).at(-1);return row?[{symbol,market,yoy:row.yoy,mom:row.mom,revenue:row.revenue,revenueMonth:row.month}]:[];});}
export function parseScreenAverages(raw:any):ScreenMetric[]{if(!Array.isArray(raw))throw Error('SCREEN_AVERAGE_SCHEMA');return raw.filter(r=>/^[1-9]\d{3}$/.test(ordinary(r))).map(r=>({symbol:ordinary(r),market:'TWSE' as const,monthlyAverage:number(r.MonthlyAveragePrice),monthlyAverageDate:iso(r.Date)}));}
async function table(kind:'valuation'|'revenue'|'average',market:'TWSE'|'TPEx'){const url=kind==='valuation'?(market==='TWSE'?'https://openapi.twse.com.tw/v1/exchangeReport/BWIBBU_ALL':'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_peratio_analysis'):kind==='average'?'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_AVG_ALL':market==='TWSE'?'https://openapi.twse.com.tw/v1/opendata/t187ap05_L':'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O';return batchMemo(kind+':'+market+':'+latestCompletedDate(),async()=>{let raw;try{raw=await readBatchJson(url);}catch(e){if(kind!=='revenue')throw e;raw=parseOfficialCsv(await officialPublicRead(`https://mopsfin.twse.com.tw/opendata/t187ap05_${market==='TWSE'?'L':'O'}.csv`,'csv'));}return kind==='valuation'?parseScreenValuations(raw,market):kind==='revenue'?parseScreenRevenues(raw,market):parseScreenAverages(raw);},v=>Array.isArray(v)&&v.length>0);}
/** One request, five whole-market tables and one cached R2 market object. No individual-stock requests. */
export async function smartScreenOverview(){const work=[['valuation','TWSE'],['valuation','TPEx'],['revenue','TWSE'],['revenue','TPEx'],['average','TWSE']] as const,results=await Promise.allSettled([...work.map(([kind,market])=>table(kind,market)),readNasMarketSnapshot().then(snapshot=>snapshot.stocks.map(q=>({symbol:q.symbol,market:q.market,date:q.tradeDate,open:q.open,high:q.high,low:q.low,close:q.close,volume:q.volume})))]),records=new Map<string,ScreenMetric>(),errors:any[]=[];for(let i=0;i<results.length;i++){const r=results[i];if(r.status==='rejected'){errors.push({dataset:i<5?work[i][0]:'R2-OHLC',market:i<5?work[i][1]:'all',errorCode:screenError(r.reason)});continue;}for(const row of r.value as ScreenMetric[]){const key=row.market+':'+row.symbol;records.set(key,{...records.get(key),...row});}}return {kind:'overview',asOf:latestCompletedDate(),records:[...records.values()],errors};}
export const smartScreenFundamentals=smartScreenOverview;
export async function smartScreenTechnical(dates:string){const days:any[]=[],errors:any[]=[];await Promise.all(dates.split(',').flatMap(date=>(['TWSE','TPEx'] as const).map(async market=>{try{days.push(await wholeMarketDay(market,date));}catch(e){errors.push({market,date,errorCode:screenError(e)});}})));return {kind:'technical',asOf:latestCompletedDate(),days,records:[],errors};}
export async function smartScreenRevenue(months:string){const records:any[]=[],errors:any[]=[];await Promise.all(months.split(',').flatMap(month=>(['TWSE','TPEx'] as const).map(async market=>{try{const rows=await officialRevenueReport(market==='TWSE'?'上市':'上櫃',month);for(const r of rows)if(/^[1-9]\d{3}$/.test(r.symbol))records.push({symbol:r.symbol,market,month:r.month,revenue:r.revenue});}catch(e){errors.push({market,month,errorCode:screenError(e)});}})));return {kind:'revenue-history',asOf:latestCompletedDate(),revenues:records,records:[],errors};}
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
export function smartScreenRead(screen:string,dates='',months='',window:5|21|60=21,fresh=false,cursor?:string,generation='',financialMarket=''){if(isIndexScreen(screen))return readIndexChart(screen);
 if(screen==='market-chips')return readMarketChips(fresh);
 if(screen==='benchmark')return (async()=>{
 const daily=await readNasDailyTechnicals().catch(()=>null);
 const same=daily?.asOf===dates?daily:null;
 return {asOf:dates,benchmark:same?.benchmark??await indexBenchmark(dates,same?.officialIndex)};
})();return screen==='financials'?smartScreenFinancials(financialMarket==='TPEx'?'TPEx':'TWSE',fresh):screen==='market'?readNasTodayMarket(fresh).then(market=>({snapshot:dashboardMarketSeed(market),index:market.index,asOf:market.dataDate})):screen==='premarket-live'?refreshPremarket():screen==='premarket'?readNasPremarket(fresh):screen==='daily'?readNasDailyTechnicals(fresh):screen==='minutes'?r2MinuteScreen(fresh,cursor,generation):screen==='history'?readR2ScreenHistory(window,fresh):screen==='technical'?smartScreenTechnical(dates):screen==='revenue-history'?smartScreenRevenue(months):smartScreenOverview();}
