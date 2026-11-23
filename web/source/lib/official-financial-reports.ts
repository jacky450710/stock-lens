import {parseOfficialCsv} from './official-market-fundamentals';
import {createOfficialPublicReader} from './official-public-read';
import {batchMemo} from './screen-market-source';
import {yahooQuarterlyIncome} from './yahoo-valuation-read';
import {stockIdentity} from './stock-universe';
import {buildFinancialReport,fiscalPeriod,fiscalQuarter,fiscalYear,type FinancialStatement,type FinancialMarket,type FinancialReport} from './financial-report';

const officialPublicRead=createOfficialPublicReader();
const fieldNames={
 symbol:/^(?:公司代號|證券代號|SecuritiesCompanyCode|CompanyCode)$/i,
 name:/^(?:公司名稱|公司簡稱|Name)$/i,
 year:/^(?:年度|年|Year)$/i,
 quarter:/^(?:季別|季度|季|Quarter)$/i,
 revenue:/^(?:營業收入(?:合計|淨額)?|利息淨收益及利息以外淨收益(?:合計)?|收益合計|總收益|OperatingRevenue)$/i,
 gross:/^(?:營業毛利(?:毛損)?(?:淨額)?|毛利(?:毛損)?|GrossProfit)$/i,
 operating:/^(?:營業利益(?:損失|淨額)?|營業淨利(?:淨損)?|OperatingIncome)$/i,
 net:/^(?:本期(?:稅後)?淨利(?:淨損)?|本期(?:稅後)?損益|稅後淨利(?:淨損)?|本期純益(?:純損)?|ProfitLoss)$/i,
 eps:/^(?:基本每股盈餘(?:損失)?(?:元)?|EPS|BasicEarningsPerShare)$/i,
 bps:/^(?:每股淨值(?:元)?|BPS)$/i,
 roe:/^(?:股東權益報酬率|權益報酬率|ROE)%?$/i,
 debtRatio:/^(?:負債比率|負債比)%?$/i
};
const label=(value:string)=>value.normalize('NFKC').replace(/[\s()（）]/g,'');
function number(value:unknown){
 if(typeof value==='number')return Number.isFinite(value)?value:null;
 if(typeof value!=='string')return null;
 const normalized=value.normalize('NFKC').trim().replaceAll(',','').replace(/[−–]/g,'-').replace(/^\((.+)\)$/,'-$1').replace(/%$/,'');
 return /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(normalized)?Number(normalized):null;
}
function text(html:string){
 return html.replace(/<[^>]*>/g,'').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/g,'&').trim();
}

function parseStatement(row:Record<string,unknown>,market:FinancialMarket,source:string,period?:number):FinancialStatement|null{
 const fields=Object.entries(row).map(([key,value])=>[label(key),value] as const);
 const get=(key:keyof typeof fieldNames)=>fields.find(([name])=>fieldNames[key].test(name))?.[1];
 const symbol=String(get('symbol')??'').trim();
 if(!/^[1-9]\d{3}$/.test(symbol))return null;
 const year=number(get('year')),q=number(get('quarter'));
 const supplied=year!==null&&q!==null&&Number.isInteger(year)&&Number.isInteger(q)&&year>=102&&q>=1&&q<=4
  ?fiscalPeriod(year<1911?year+1911:year,q):null;
 // Archived consolidated statements are keyed by the year and season in the MOPS request.
 if(period!==undefined&&supplied!==null&&supplied!==period)return null;
 const effective=supplied??period;
 if(effective===undefined||effective>publishedQuarter(0)||effective<fiscalPeriod(2013,1))return null;
 if(Object.entries(row).some(([key,v])=>/報表別|報表類型/.test(key)&&/個體|個別/.test(String(v))))return null;
 const revenue=number(get('revenue')),gross=number(get('gross')),operating=number(get('operating')),net=number(get('net')),eps=number(get('eps'));
 if(revenue===null&&net===null&&eps===null)return null;
 return {symbol,name:String(get('name')||stockIdentity(symbol)?.name||symbol).trim(),market,period:effective,basis:'cumulative',source,
  revenue:revenue===null?null:revenue*1000,gross:gross===null?null:gross*1000,operating:operating===null?null:operating*1000,
  net:net===null?null:net*1000,eps,bps:number(get('bps')),roe:number(get('roe')),debtRatio:number(get('debtRatio'))};
}
export function parseMopsFinancialStatements(html:string,market:FinancialMarket,period:number,source:string){
 const rows:FinancialStatement[]=[];
 for(const table of html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)){
  let headers:string[]=[];
  for(const tr of table[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
   const cells=[...tr[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(cell=>text(cell[1]));
   if(cells.some(cell=>fieldNames.symbol.test(label(cell)))&&cells.some(cell=>fieldNames.eps.test(label(cell)))){headers=cells;continue;}
   if(!headers.length||headers.length>cells.length)continue;
   const parsed=parseStatement(Object.fromEntries(headers.map((key,index)=>[key,cells[index]])),market,source,period);
   if(parsed)rows.push(parsed);
  }
 }
 return rows;
}
// Start with the most recently ended quarter, even if its reporting deadline is still ahead.
function publishedQuarter(offset:number){
 const now=new Date(Date.now()+8*3600000),month=now.getUTCMonth(),quarter=Math.floor(month/3)+1;
 return fiscalPeriod(now.getUTCFullYear(),quarter)-1-offset;
}
const archiveUrl=(market:FinancialMarket,period:number)=>{
 const query=new URLSearchParams({encodeURIComponent:'1',step:'1',firstin:'1',off:'1',TYPEK:market==='TWSE'?'sii':'otc',
  year:String(fiscalYear(period)-1911),season:String(fiscalQuarter(period)).padStart(2,'0')});
 return 'https://mopsov.twse.com.tw/mops/web/ajax_t163sb04?'+query;
};
function archived(market:FinancialMarket,period:number){
 const url=archiveUrl(market,period);
 return batchMemo(`income-sheet-v1:${market}:${period}`,async()=>{
  const read=async(source:string)=>parseMopsFinancialStatements(await officialPublicRead(source,'html',3000),market,period,source);
  try{const rows=await read(url);if(rows.length)return rows;}catch{}
  return read(url.replace('mopsov.twse.com.tw','mops.twse.com.tw'));
 },rows=>Array.isArray(rows)&&rows.length>0);
}
async function openIncome(market:FinancialMarket){
 const suffix=market==='TWSE'?'L':'O';
 const url=market==='TWSE'?'https://openapi.twse.com.tw/v1/opendata/t187ap14_L':'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap14_O';
 const csv='https://mopsfin.twse.com.tw/opendata/t187ap14_'+suffix+'.csv';
 const parse=(rows:Record<string,unknown>[],source:string)=>rows.flatMap(row=>{
  const parsed=parseStatement(row,market,source);return parsed?[parsed]:[];
 });
 return batchMemo('income-open-v1:'+market,async()=>{
  try{
   const rows=parse(await officialPublicRead(url,'json',3500),url);
   if(rows.length)return rows;
  }catch{}
  return parse(parseOfficialCsv(await officialPublicRead(csv,'csv',3000)),csv);
 },rows=>Array.isArray(rows)&&rows.length>0);
}
export function financialMarketReports(market:FinancialMarket){
 // At most six whole-market reads per exchange, independent of how many symbols are screened.
 return batchMemo('financial-reports-v1:'+market,async()=>{
  const open=openIncome(market);
  const readPeriods=(periods:number[])=>Promise.all(periods.map(offset=>archived(market,publishedQuarter(offset)).catch(()=>[])));
  const history=(async()=>[...await readPeriods([0,1,2]),...await readPeriods([3,4])].flat())();
  const [latest,available]=await Promise.all([open.catch(()=>[]),history]);
  const companies=new Map<string,Map<number,FinancialStatement>>();
  // Prefer dated MOPS archive rows, which include industry-specific statements.
  for(const row of [...latest,...available]){
   let periods=companies.get(row.symbol);
   if(!periods){periods=new Map();companies.set(row.symbol,periods);}
   const previous=periods.get(row.period);
   if(previous){
    const same=['revenue','gross','operating','net','eps'].every(key=>previous[key as keyof FinancialStatement]===row[key as keyof FinancialStatement]);
    if(same||row.revenue===null&&previous.revenue!==null)continue;
   }
   periods.set(row.period,row);
  }
  return [...companies.values()].flatMap(periods=>{
   const report=buildFinancialReport([...periods.values()]);
   return report?[report]:[];
  });
 },rows=>Array.isArray(rows)&&rows.length>0);
}
function parseYahooStatement(raw:any,symbol:string,market:FinancialMarket,name:string):FinancialStatement|null{
 const timestamp=number(raw.endDate?.raw??raw.endDate);
 if(timestamp===null)return null;
 const date=new Date(timestamp*1000);
 if(!Number.isFinite(date.getTime()))return null;
 const month=date.getUTCMonth()+1;
 if(month%3!==0||(date.getUTCDate()!==new Date(Date.UTC(date.getUTCFullYear(),month,0)).getUTCDate()))return null;
 const period=fiscalPeriod(date.getUTCFullYear(),month/3);
 if(period>publishedQuarter(0))return null;
 const get=(value:any)=>number(value?.raw??value);
 const revenue=get(raw.totalRevenue),gross=get(raw.grossProfit),operating=get(raw.operatingIncome),net=get(raw.netIncome),eps=get(raw.basicEPS??raw.dilutedEPS);
 if(revenue===null&&net===null&&eps===null)return null;
 return {symbol,name,market,period,basis:'quarter',source:'https://finance.yahoo.com/quote/'+symbol+(market==='TPEx'?'.TWO':'.TW')+'/financials/',
  revenue,gross,operating,net,eps,bps:null,roe:null,debtRatio:null};
}
export async function stockFinancialReport(symbol:string,market:FinancialMarket):Promise<FinancialReport|null>{
 const report=await financialMarketReports(market).then(rows=>rows.find(row=>row.symbol===symbol)??null).catch(()=>null);
 if(report||market!=='TPEx')return report;
 try{
  const result=await yahooQuarterlyIncome(symbol,'上櫃');
  const currency=result.price?.financialCurrency?.raw??result.price?.financialCurrency??result.price?.currency?.raw??result.price?.currency;
  const name=stockIdentity(symbol)?.name??symbol;
  const rows:FinancialStatement[]=result.incomeStatementHistoryQuarterly.incomeStatementHistory.flatMap((raw:any)=>{
   const row=parseYahooStatement(raw,symbol,market,name);
   if(!row)return [];
   return [{...row,eps:currency==='TWD'?row.eps:null}];
  });
  // Vendor data may fill a detail card. Only exchange filings participate in the market screen.
  const fallback=buildFinancialReport(rows);
  return fallback?{...fallback,net:currency==='TWD'?fallback.net:null,changes:null,comparison:null,comparisonPeriod:null,threeRatesUp:null}:null;
 }catch{return null;}
}
