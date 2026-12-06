import {boundedText} from './premium-batch-writer';
import {validDate} from './data-integrity';
import {batchMemo} from './screen-market-source';
import {fiscalPeriod,type FinancialMarket,type FinancialStatement} from './financial-report';

type Metric='revenue'|'gross'|'operating'|'net'|'eps';
const finmindKeys:Record<Metric,readonly string[]>={
 revenue:['Revenue'],gross:['GrossProfit','GrossProfitFromOperations'],operating:['OperatingIncome'],
 net:['IncomeAfterTaxes','IncomeAfterTax'],eps:['EPS']
};
const yahooKeys:Record<Metric,readonly string[]>={
 revenue:['quarterlyTotalRevenue','quarterlyOperatingRevenue'],gross:['quarterlyGrossProfit'],operating:['quarterlyOperatingIncome'],
 net:['quarterlyNetIncomeIncludingNoncontrollingInterests','quarterlyNetIncome'],eps:['quarterlyBasicEPS','quarterlyDilutedEPS']
};
const finite=(value:unknown)=>typeof value==='number'&&Number.isFinite(value);
function quarterFromDate(date:unknown){
 if(typeof date!=='string'||!validDate(date))return null;
 const year=Number(date.slice(0,4)),month=Number(date.slice(5,7));
 if(month%3!==0||Number(date.slice(8))!==new Date(Date.UTC(year,month,0)).getUTCDate()||date>new Date().toISOString().slice(0,10))return null;
 return fiscalPeriod(year,month/3);
}

function quarterlyRows(grouped:Map<number,Map<string,number>>,keys:Record<Metric,readonly string[]>,
 symbol:string,market:FinancialMarket,name:string,source:string):FinancialStatement[]{
 return [...grouped].map(([period,values])=>{
  const get=(metric:Metric)=>keys[metric].map(key=>values.get(key)).find(value=>value!==undefined)??null;
  return {symbol,market,name,source,period,basis:'quarter',revenue:get('revenue'),gross:get('gross'),
   operating:get('operating'),net:get('net'),eps:get('eps'),bps:null,roe:null,debtRatio:null};
 });
}

export function parseFinMindFinancials(payload:any,symbol:string,market:FinancialMarket,name:string){
 if(Number(payload?.status)!==200||!Array.isArray(payload.data))throw Error('FINMIND_FINANCIAL_RESPONSE_INVALID');
 const groups=new Map<number,Map<string,number>>();
 const keys=new Set(Object.values(finmindKeys).flat());
 for(const row of payload.data){
  if(row?.stock_id!==symbol||!keys.has(row.type)||!finite(row.value))continue;
  const date=quarterFromDate(row.date);
  if(date===null)continue;
  const values=groups.get(date)||new Map<string,number>();
  values.set(row.type,row.value);groups.set(date,values);
 }
 return quarterlyRows(groups,finmindKeys,symbol,market,name,'https://finmind.github.io/tutor/TaiwanMarket/Fundamental/');
}

export function parseYahooFinancials(payload:any,symbol:string,market:FinancialMarket,name:string){
 if(!Array.isArray(payload?.timeseries?.result)||payload.timeseries.error)throw Error('YAHOO_FINANCIAL_RESPONSE_INVALID');
 const ticker=symbol+(market==='TPEx'?'.TWO':'.TW'),types=new Set(Object.values(yahooKeys).flat());
 const groups=new Map<number,Map<string,number>>();
 for(const series of payload.timeseries.result){
  const type=series?.meta?.type?.[0];
  if(!types.has(type)||series?.meta?.symbol?.[0]!==ticker||!Array.isArray(series[type]))continue;
  for(const row of series[type]){
   if(!finite(row?.reportedValue?.raw)||row.currencyCode&&row.currencyCode!=='TWD'||row.periodType&&row.periodType!=='3M')continue;
   const period=quarterFromDate(row.asOfDate);
   if(period===null)continue;
   const values=groups.get(period)||new Map<string,number>();
   values.set(type,row.reportedValue.raw);groups.set(period,values);
  }
 }
 return quarterlyRows(groups,yahooKeys,symbol,market,name,'https://finance.yahoo.com/quote/'+ticker+'/financials/');
}

const blockedUntil={finmind:0,yahoo:0};
export function readStockFinancialHistory(provider:keyof typeof blockedUntil,symbol:string,market:FinancialMarket,name:string){
 return batchMemo(`income-history-v1:${provider}:${market}:${symbol}`,async()=>{
  if(Date.now()<blockedUntil[provider])throw Error('FINANCIAL_PROVIDER_RATE_LIMIT');
  const today=new Date(),start=new Date(today);
  // Include the prior-year reference for every displayed quarter.
  start.setUTCFullYear(start.getUTCFullYear()-3);
  const ticker=symbol+(market==='TPEx'?'.TWO':'.TW');
  const url=provider==='finmind'?new URL('https://api.finmindtrade.com/api/v4/data'):
   new URL('https://query2.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/'+ticker);
  url.search=new URLSearchParams(provider==='finmind'?{
   dataset:'TaiwanStockFinancialStatements',data_id:symbol,start_date:start.toISOString().slice(0,10),end_date:today.toISOString().slice(0,10)
  }:{
   symbol:ticker,type:Object.values(yahooKeys).flat().join(','),period1:String(Math.floor(start.getTime()/1000)),
   period2:String(Math.floor(today.getTime()/1000)),merge:'false',padTimeSeries:'true'
  }).toString();
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(4500),
   headers:{Accept:'application/json','User-Agent':'StockLens/2.0'}});
  if(!response.ok){
   if(response.status===429)blockedUntil[provider]=Date.now()+5*60_000;
   await response.body?.cancel();
   throw Error('FINANCIAL_PROVIDER_HTTP_'+response.status);
  }
  const payload=JSON.parse(await boundedText(response,450_000));
  if(provider==='finmind'&&Number(payload?.status)===429)blockedUntil.finmind=Date.now()+5*60_000;
  return provider==='finmind'?parseFinMindFinancials(payload,symbol,market,name):parseYahooFinancials(payload,symbol,market,name);
 },rows=>Array.isArray(rows)&&rows.length>0);
}
