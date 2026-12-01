import catalog from './stock-universe';
import {classifyStock} from './market-themes';
import {peerIndustryGroup} from './peer-pe';
import {batchMemo} from './screen-market-source';
import {readNasFinancialStock} from './nas-financial-reports';
import {readNasDailyPublication,readNasQuarterClosingPrices} from './nas-daily-prices';
import {stockProfitForecast,type ForwardPeer,type GrowthValuationInputs} from './stock-profit-forecast';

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

export function readStockGrowthValuation(symbol:string,market:'上市'|'上櫃',through:string,refresh=false):Promise<GrowthValuationInputs>{
 const code=market==='上櫃'?'TPEx':'TWSE';
 const load=async()=>{
  const [published,daily,peers]=await Promise.all([
   readNasFinancialStock(symbol,code,refresh,60).catch(()=>null),
   readNasDailyPublication(symbol,code,refresh).catch(()=>null),
   peerForecasts(symbol,through).catch(()=>({peerGroup:null,peers:[]})),
  ]);
  const report=published?.financialReport??null,quote=daily?.quote;
  const close=quote?.canonical&&quote.hasTrade!==false&&quote.tradeDate<=through?{date:quote.tradeDate,price:quote.price}:null;
  const bars=(daily?.bars||[]).filter(row=>row.volumeBasis==='official');
  const closes=report?await readNasQuarterClosingPrices(symbol,code,through,report.period,bars).catch(()=>[]):[];
  return {revenue:published?.revenueHistory||[],report,capital:published?.companyProfile?.paidInCapital??null,
   shares:published?.companyProfile?.issueShares??null,cashFlow:published?.cashFlow??null,close,closes,bars,...peers};
 };
 return refresh?load():batchMemo('growth-valuation-r2-v2:'+code+':'+symbol+':'+through,load,value=>!!value?.report||!!value?.revenue?.length);
}
