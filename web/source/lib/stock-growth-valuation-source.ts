import catalog from './stock-universe';
import {classifyStock} from './market-themes';
import {peerIndustryGroup} from './peer-pe';
import {batchMemo} from './screen-market-source';
import {boundedText} from './premium-batch-writer';
import {readNasFinancialStock} from './nas-financial-reports';
import {pagesYahooQuarterCloses} from './personal-otc-market';
import {stockProfitForecast,type ForecastRevenue,type ForwardPeer,type GrowthValuationInputs} from './stock-profit-forecast';

let revenueCooldown=0;

function monthlyRevenue(symbol:string,through:string){
 return batchMemo('growth-revenue-v1:'+symbol+':'+through,async()=>{
  if(Date.now()<revenueCooldown)throw Error('GROWTH_REVENUE_RATE_LIMIT');
  const year=Number(through.slice(0,4));
  const url=new URL('https://api.finmindtrade.com/api/v4/data');
  url.search=new URLSearchParams({dataset:'TaiwanStockMonthRevenue',data_id:symbol,start_date:`${year-5}-01-01`,end_date:through}).toString();
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(4500),headers:{Accept:'application/json','User-Agent':'StockLens/2.0'}});
  if(!response.ok){
   if(response.status===429)revenueCooldown=Date.now()+300_000;
   await response.body?.cancel().catch(()=>{});
   throw Error('GROWTH_REVENUE_UNAVAILABLE');
  }
  const body=JSON.parse(await boundedText(response,128_000));
  if(Number(body?.status)===429)revenueCooldown=Date.now()+300_000;
  if(Number(body?.status)!==200||!Array.isArray(body.data)||body.data.length>84)throw Error('GROWTH_REVENUE_INVALID');
  return (body.data as Record<string,unknown>[]).flatMap((row):ForecastRevenue[]=>{
   const year=Number(row.revenue_year),month=Number(row.revenue_month),revenue=row.revenue;
   if(row.stock_id!==symbol||!Number.isSafeInteger(year)||year<2000||!Number.isInteger(month)||month<1||month>12||
    typeof revenue!=='number'||!Number.isFinite(revenue)||revenue<0)return [];
   const label=`${year}-${String(month).padStart(2,'0')}`;
   return label<through.slice(0,7)?[{month:label,revenue}]:[];
  });
 },rows=>Array.isArray(rows)&&rows.length>0);
}

let grouping:Map<string,Pick<ForwardPeer,'symbol'|'market'>[]>|undefined;
function comparableStocks(symbol:string){
 const group=peerIndustryGroup(classifyStock(symbol,null));
 if(!group)return {group:null,candidates:[]};
 if(!grouping){
  grouping=new Map();
  for(const stock of catalog.stocks){
   if(!/^[1-9]\d{3}$/.test(stock.id)||!['上市','上櫃'].includes(stock.market))continue;
   const industry=peerIndustryGroup(classifyStock(stock.id,null));
   if(!industry)continue;
   const list=grouping.get(industry.key)||[];
   list.push({symbol:stock.id,market:stock.market==='上櫃'?'TPEx':'TWSE'});
   grouping.set(industry.key,list);
  }
 }
 return {group:group.label,candidates:(grouping.get(group.key)||[]).filter(row=>row.symbol!==symbol).slice(0,6)};
}

async function peerForecasts(symbol:string,through:string){
 const {group,candidates}=comparableStocks(symbol),peers:ForwardPeer[]=[];
 // Only a bounded sample of existing R2 financial shards. No vendor or per-peer stock analysis.
 for(let i=0;i<candidates.length;i+=2){
  const results=await Promise.all(candidates.slice(i,i+2).map(async candidate=>{
   const published=await readNasFinancialStock(candidate.symbol,candidate.market).catch(()=>null);
   const company=published?.companyProfile;
   if(!published?.financialReport)return null;
   const forecast=stockProfitForecast({report:published.financialReport,revenue:published.revenueHistory,asOf:through,
    capital:company?.paidInCapital,shares:company?.issueShares});
   const eps=forecast.estimate?.fullYear.mid;
   return typeof eps==='number'&&eps>0?{...candidate,eps,year:forecast.year}:null;
  }));
  for(const result of results)if(result)peers.push(result);
 }
 return {peerGroup:group,peers};
}

export function readStockGrowthValuation(symbol:string,market:'上市'|'上櫃',through:string):Promise<GrowthValuationInputs>{
 return batchMemo('growth-valuation-v1:'+market+':'+symbol+':'+through,async()=>{
  const [months,closes,peers]=await Promise.all([
   monthlyRevenue(symbol,through).catch(()=>[]),
   pagesYahooQuarterCloses(symbol,market).catch(()=>[]),
   peerForecasts(symbol,through).catch(()=>({peerGroup:null,peers:[]})),
  ]);
  return {months,closes,...peers};
 });
}
