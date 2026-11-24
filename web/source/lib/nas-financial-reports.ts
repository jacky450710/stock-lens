import {createNasObjectReader,nasR2Configured} from './nas-institutional-reader';
import {marketReaderEnvironment} from './site-mode';
import type {FinancialMarket,FinancialReport,Rates} from './financial-report';

const number=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)?value:null;
const fields=['gross','operating','net'] as const;
type HistoryRow={period:number;eps:number|null;cumEps:number|null;netIncome:number|null;cumNetIncome:number|null;
 grossMargin:number|null;operatingMargin:number|null;netMargin:number|null;
 cumGrossMargin:number|null;cumOperatingMargin:number|null;cumNetMargin:number|null};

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
   rateHistory:history.filter(row=>row.period>period-8).map(row=>{
    const before=history.find(prior=>prior.period===row.period-1),now=rates(row);
    return {period:row.period,rates:now,changes:before?changes(now,rates(before)):null};
   }).filter(row=>fields.some(field=>row.rates[field]!==null)),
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
