import {createNasObjectReader,nasR2Configured} from './nas-institutional-reader';
import {marketReaderEnvironment} from './site-mode';
import {disclosureDate} from './fundamental-normalization';
import type {CashFlowSummary,FinancialMarket,FinancialReport,Rates} from './financial-report';

const number=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)?value:null;
const fields=['gross','operating','net'] as const;
type HistoryRow={period:number;eps:number|null;cumEps:number|null;netIncome:number|null;cumNetIncome:number|null;
 grossMargin:number|null;operatingMargin:number|null;netMargin:number|null;
 cumGrossMargin:number|null;cumOperatingMargin:number|null;cumNetMargin:number|null;pretaxMargin?:number|null;cumPretaxMargin?:number|null};

const rates=(row:HistoryRow,cumulative=false):Rates=>cumulative
 ?{gross:number(row.cumGrossMargin),operating:number(row.cumOperatingMargin),net:number(row.cumNetMargin)}
 :{gross:number(row.grossMargin),operating:number(row.operatingMargin),net:number(row.netMargin)};

function changes(now:Rates,prior:Rates):Rates{
 const delta=(key:typeof fields[number])=>now[key]!==null&&prior[key]!==null?now[key]!-prior[key]!:null;
 return {gross:delta('gross'),operating:delta('operating'),net:delta('net')};
}

export function parseNasFinancialReports(doc:any){
 if(doc?.documentType!=='fundamentals-history'||doc.schemaVersion!==1||
  !/^fundamentals-[\da-f]{32}$/.test(doc.generationId)||!Number.isFinite(Date.parse(doc.generatedAt))||
  !Array.isArray(doc.stocks)||doc.stocks.length!==doc.count||doc.count<1||doc.count>5000)
  throw Error('R2_FUNDAMENTALS_INVALID');
 const reports=new Map<string,FinancialReport>();
 for(const stock of doc.stocks){
  if(!stock||!/^[1-9]\d{3}$/.test(stock.symbol)||!['TWSE','TPEx'].includes(stock.market)||
   !Number.isSafeInteger(stock.period)||!Array.isArray(stock.history)||stock.history.length>12)continue;
  const history:HistoryRow[]=stock.history.filter((row:any)=>Number.isSafeInteger(row?.period)&&row.period<=stock.period&&row.period>stock.period-12)
   .sort((a:HistoryRow,b:HistoryRow)=>b.period-a.period);
  const current=history.find(row=>row.period===stock.period);
  if(!current)continue;
  const {symbol,market,period}=stock;
  const comparison=stock.comparison==='qoq'&&stock.comparisonPeriod===period-1?'qoq'
   :stock.comparison==='yoy'&&stock.comparisonPeriod===period-4?'yoy':null;
  const deltas={gross:number(stock.grossMarginDelta),operating:number(stock.operatingMarginDelta),net:number(stock.netMarginDelta)};
  const comparable=!!comparison&&fields.every(field=>deltas[field]!==null);
  const basis=comparison==='yoy'||fields.every(field=>rates(current)[field]===null)?'cumulative':'quarter';
  const name=typeof stock.name==='string'&&stock.name.trim()?stock.name:symbol;
  reports.set(market+':'+symbol,{symbol,market,name,period,basis,source:'https://mopsov.twse.com.tw/mops/web/t163sb04',
   rates:rates(current,basis==='cumulative'),changes:comparable?deltas:null,
   comparison:comparable?comparison:null,comparisonPeriod:comparable?stock.comparisonPeriod:null,
   threeRatesUp:comparable&&typeof stock.threeRatesUp==='boolean'?stock.threeRatesUp:null,
   quarterEps:number(current.eps),cumulativeEps:number(current.cumEps),
   net:basis==='quarter'?number(current.netIncome):number(current.cumNetIncome),bps:null,roe:null,debtRatio:null,
   epsHistory:history.map(row=>({period:row.period,quarter:number(row.eps),cumulative:number(row.cumEps),cumulativeBasis:'reported'})),
   rateHistory:history.map(row=>{
    const before=history.find(prior=>prior.period===row.period-1),now=rates(row);
    return {period:row.period,rates:now,cumulativeRates:rates(row,true),pretax:number(row.pretaxMargin),
     cumulativePretax:number(row.cumPretaxMargin),netIncome:number(row.netIncome),changes:before?changes(now,rates(before)):null};
   }),
  });
 }
 if(!reports.size)throw Error('R2_FUNDAMENTALS_EMPTY');
 return {generationId:doc.generationId as string,generatedAt:doc.generatedAt as string,reports};
}

type Publication=ReturnType<typeof parseNasFinancialReports>;
let cached:{checkedAt:number;data:Publication|null}|undefined;
let pending:Promise<Publication|null>|undefined;
export function readNasFinancialReports(refresh=false){
 if(pending)return pending;
 if(!refresh&&cached&&Date.now()-cached.checkedAt<60_000)return Promise.resolve(cached.data);
 pending=(async()=>{
  const config=marketReaderEnvironment();
  let data=cached?.data??null;
  if(nasR2Configured(config))try{
   const read=createNasObjectReader({account:'f3daff96c8ef17ca3dc70c3ef051546e',bucket:'stock-lens-private',
    accessKey:String(config.R2_ACCESS_KEY_ID||''),secretKey:String(config.R2_SECRET_ACCESS_KEY||'')},fetch,{timeoutMs:5000});
   const file=await read('fundamentals_latest.json');
   const next=parseNasFinancialReports(JSON.parse(new TextDecoder().decode(file)));
   if(!data||Date.parse(next.generatedAt)>=Date.parse(data.generatedAt))data=next;
  }catch{}
  cached={checkedAt:Date.now(),data};
  return data;
 })().finally(()=>{pending=undefined;});
 return pending;
}

export async function readNasStockFinancialReport(symbol:string,market:FinancialMarket){
 return (await readNasFinancialReports())?.reports.get(market+':'+symbol)??null;
}

const source='MOPS 歷史月營收公告';
export type PublishedRevenue={month:string;revenue:number;mom:number|null;yoy:number|null;cumRevenue:number|null;cumYoy:number|null;symbol:string;market:string;source:string;verified:true};
type RevenueMetrics={revenueMonth?:string;revenue?:number|null;mom?:number|null;yoy?:number|null;revenueGrowthMonths?:number|null;revenueGrowing?:boolean;revenueHigh12?:boolean};
export type PublishedFinancialMetric=Omit<import('./financial-report').FinancialScreenMetric,'period'>&{period:number|null;cashFlow?:CashFlowSummary}&RevenueMetrics;

function publicationIdentity(doc:any,type:string){
 return doc?.documentType===type&&doc.schemaVersion===2&&(/^fundamentals-[\da-f]{32}$/.test(doc.generationId)||
  /^\d{8}T\d{12}$/.test(doc.generationId)&&/^fundamentals-[\da-f]{32}$/.test(doc.fundamentalsGenerationId))&&
  Number.isFinite(Date.parse(doc.generatedAt))&&Array.isArray(doc.records);
}

function parseCashFlow(value:unknown):CashFlowSummary|null{
 if(!Array.isArray(value))return null;
 const [signal,delta,rows]=value;
 if(!Array.isArray(rows)||rows.length>4)return null;
 const history:CashFlowSummary['history']=[];
 for(const row of rows){
  if(!Array.isArray(row))continue;
  const [period,perShare,operating,investing,ppePurchase]=row;
  const operatingThousands=number(operating),investingThousands=number(investing);
  if(!Number.isSafeInteger(period)||operatingThousands===null||investingThousands===null)continue;
  // Optional fifth field is the separately disclosed PPE purchase cash flow, in thousand TWD.
  const capexThousands=number(ppePurchase);
  history.push({period,perShare:number(perShare),operatingThousands,investingThousands,
   ...(capexThousands===null?{}:{capexThousands})});
 }
 if(!history.length)return null;
 history.sort((a,b)=>a.period-b.period);
 const comparable=history.length>=3&&history.slice(-3).every(row=>row.perShare!==null)&&number(delta)!==null;
 return {cashFountain:comparable&&typeof signal==='boolean'?signal:null,changePerShare:comparable?number(delta):null,history};
}

function screeningRecord(market:FinancialMarket,symbol:string,name:string,fields:any[],revenue:any[]):PublishedFinancialMetric{
 const [period,comparison,,threeRatesUp,gross,operating,net,grossRate,operatingRate,netRate,eps,cumEps]=fields;
 const [month,amount,mom,yoy,streak,growing,high]=revenue;
 return {symbol,market,name,period:Number.isSafeInteger(period)?period:null,comparison:comparison==='qoq'||comparison==='yoy'?comparison:null,
  changes:{gross:number(gross),operating:number(operating),net:number(net)},threeRatesUp:typeof threeRatesUp==='boolean'?threeRatesUp:null,
  rates:{gross:number(grossRate),operating:number(operatingRate),net:number(netRate)},quarterEps:number(eps),cumulativeEps:number(cumEps),
  ...(/^\d{4}-(0[1-9]|1[0-2])$/.test(month)?{revenueMonth:month,revenue:number(amount),mom:number(mom),yoy:number(yoy),revenueGrowthMonths:number(streak),
   revenueGrowing:typeof growing==='boolean'?growing:undefined,revenueHigh12:typeof high==='boolean'?high:undefined}:{})};
}

export function parseNasFinancialSummary(doc:any){
 if(!publicationIdentity(doc,'fundamentals-summary')||doc.records.length>5000||doc.count!==doc.records.length)throw Error('R2_FUNDAMENTALS_SUMMARY_INVALID');
 const records:PublishedFinancialMetric[]=[];
 for(const row of doc.records){
  if(!Array.isArray(row))continue;
  const [market,symbol,name,financial,revenue,cash]=row;
  if(!['TWSE','TPEx'].includes(market)||!/^[1-9]\d{3}$/.test(symbol)||!Array.isArray(financial)||!Array.isArray(revenue))continue;
  const record=screeningRecord(market,symbol,typeof name==='string'?name:symbol,financial,revenue),cashFlow=parseCashFlow(cash);
  records.push(cashFlow?{...record,cashFlow}:record);
 }
 if(!records.length)throw Error('R2_FUNDAMENTALS_SUMMARY_EMPTY');
 return {generationId:doc.generationId as string,generatedAt:doc.generatedAt as string,records};
}

export type PublishedCompanyProfile={fullName:string;industryCode:string;paidInCapital:number|null;issueShares:number|null;dataDate:string|null};

function companyProfile(value:unknown):PublishedCompanyProfile|null{
 if(!Array.isArray(value)||typeof value[0]!=='string'||!value[0].trim())return null;
 const [fullName,industry,capital,shares,asOf]=value;
 const positiveInteger=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0?n:null;
 return {fullName,industryCode:typeof industry==='string'?industry:'',paidInCapital:positiveInteger(capital),
  issueShares:positiveInteger(shares),dataDate:typeof asOf==='string'?disclosureDate(asOf):null};
}

export function parseNasFinancialShard(doc:any,market:FinancialMarket,prefix:string){
 if(!publicationIdentity(doc,'fundamentals-shard')||doc.market!==market||doc.prefix!==prefix||doc.records.length>100)
  throw Error('R2_FUNDAMENTALS_SHARD_INVALID');
 const stocks=new Map<string,{financialReport:FinancialReport|null;revenueHistory:PublishedRevenue[];companyProfile:PublishedCompanyProfile|null;cashFlow:CashFlowSummary|null}>();
 const reports=[];
 for(const row of doc.records){
  if(!Array.isArray(row))continue;
  const [symbol,name,financial,history,revenue,company,cash]=row;
  if(!/^[1-9]\d{3}$/.test(symbol)||!symbol.startsWith(prefix)||!Array.isArray(financial)||!Array.isArray(revenue)||!Array.isArray(history)||
   revenue.length>60||history.length>12)continue;
  const revenueHistory:PublishedRevenue[]=revenue.flatMap<PublishedRevenue>((v:unknown)=>{
   if(!Array.isArray(v))return [];
   const [month,amount,mom,yoy,cumulative,cumYoy]=v;
   if(typeof month!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||number(amount)===null||amount<0)return [];
   return [{month,revenue:amount,mom:number(mom),yoy:number(yoy),cumRevenue:number(cumulative),cumYoy:number(cumYoy),
    symbol,market:market==='TWSE'?'上市':'上櫃',source,verified:true}];
  }).sort((a:PublishedRevenue,b:PublishedRevenue)=>a.month.localeCompare(b.month));
  stocks.set(symbol,{financialReport:null,revenueHistory,companyProfile:companyProfile(company),cashFlow:parseCashFlow(cash)});
  const [period,comparison,comparisonPeriod,threeRatesUp,grossMarginDelta,operatingMarginDelta,netMarginDelta]=financial;
  if(Number.isSafeInteger(period)&&history.length)reports.push({symbol,name,market,period,comparison,comparisonPeriod,threeRatesUp,grossMarginDelta,
   operatingMarginDelta,netMarginDelta,history:history.filter(Array.isArray).map(([period,grossMargin,operatingMargin,netMargin,cumGrossMargin,
    cumOperatingMargin,cumNetMargin,eps,cumEps,netIncome,cumNetIncome,pretaxMargin,cumPretaxMargin]:any[])=>({period,grossMargin,operatingMargin,netMargin,
    cumGrossMargin,cumOperatingMargin,cumNetMargin,eps,cumEps,netIncome,cumNetIncome,pretaxMargin,cumPretaxMargin}))});
 }
 if(reports.length){
  // Daily releases wrap this shard in an outer generation. The financial parser validates the original generation.
  const generationId=doc.generationId.startsWith('fundamentals-')?doc.generationId:doc.fundamentalsGenerationId;
  const result=parseNasFinancialReports({...doc,generationId,documentType:'fundamentals-history',schemaVersion:1,stocks:reports,count:reports.length});
  for(const report of result.reports.values())stocks.get(report.symbol)!.financialReport=report;
 }
 return {generationId:doc.generationId as string,stocks};
}

const lightweight=new Map<string,{at:number;value:unknown}>();
const lightPending=new Map<string,Promise<unknown>>();
function readLight<T>(path:string,parse:(doc:any)=>T,refresh=false):Promise<T|null>{
 const previous=lightweight.get(path);
 if(!refresh&&previous&&Date.now()-previous.at<60_000)return Promise.resolve(previous.value as T|null);
 const pending=lightPending.get(path);
 if(pending)return pending as Promise<T|null>;
 const task=(async()=>{
  const env=marketReaderEnvironment();
  let value=(previous?.value??null) as T|null;
  if(nasR2Configured(env))try{
   const read=createNasObjectReader({account:'f3daff96c8ef17ca3dc70c3ef051546e',bucket:'stock-lens-private',
    accessKey:String(env.R2_ACCESS_KEY_ID||''),secretKey:String(env.R2_SECRET_ACCESS_KEY||'')},fetch,{timeoutMs:3500,cacheAlias:!refresh});
   value=parse(JSON.parse(new TextDecoder().decode(await read(path))));
  }catch{}
  if(lightweight.size>=24&&!lightweight.has(path))lightweight.delete(lightweight.keys().next().value!);
  lightweight.set(path,{at:Date.now(),value});
  return value;
 })().finally(()=>lightPending.delete(path));
 lightPending.set(path,task);
 return task;
}
export const readNasFinancialSummary=(refresh=false)=>readLight('fundamentals_summary.json',parseNasFinancialSummary,refresh);
export async function readNasFinancialStock(symbol:string,market:FinancialMarket,refresh=false,revenueLimit=15){
 if(!/^[1-9]\d{3}$/.test(symbol))return null;
 const prefix=symbol.slice(0,2);
 const shard=await readLight('fundamentals/'+market+'/'+prefix+'.json',doc=>parseNasFinancialShard(doc,market,prefix),refresh);
 const stock=shard?.stocks.get(symbol);
 return stock&&shard?{...stock,revenueHistory:stock.revenueHistory.slice(-revenueLimit),generationId:shard.generationId}:null;
}
