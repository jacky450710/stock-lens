export type FinancialMarket = 'TWSE' | 'TPEx';
export type FinancialBasis = 'quarter' | 'cumulative';
export type FinancialStatement = {
 symbol:string; name:string; market:FinancialMarket; period:number; basis:FinancialBasis; source:string;
 revenue:number|null; gross:number|null; operating:number|null; net:number|null; eps:number|null;
 bps:number|null; roe:number|null; debtRatio:number|null;
};
const rateKeys=['gross','operating','net'] as const;
export type RateKey=typeof rateKeys[number];
type Rates=Record<RateKey,number|null>;
export type FinancialReport = {
 symbol:string; name:string; market:FinancialMarket; period:number; basis:FinancialBasis; source:string;
 rates:Rates; changes:Rates|null; comparison:'qoq'|'yoy'|null; comparisonPeriod:number|null; threeRatesUp:boolean|null;
 cumulativeEps:number|null; quarterEps:number|null; net:number|null; bps:number|null; roe:number|null; debtRatio:number|null;
 epsHistory:{period:number;quarter:number|null;cumulative:number|null}[];
};

export type FinancialScreenMetric=Pick<FinancialReport,'symbol'|'name'|'market'|'period'|'changes'|'comparison'|'threeRatesUp'|'rates'|'cumulativeEps'|'quarterEps'>;

export const fiscalPeriod=(year:number,quarter:number)=>year*4+quarter-1;
export const fiscalYear=(period:number)=>Math.floor(period/4);
export const fiscalQuarter=(period:number)=>period%4+1;
export const financialPeriodLabel=(period:number)=>fiscalYear(period)+' Q'+fiscalQuarter(period);
export const financialComparisonLabel=(report:Pick<FinancialReport,'comparison'>)=>report.comparison==='qoq'?'較上季':report.comparison==='yoy'?'較去年同期':'';

const difference=(a:number|null,b:number|null)=>a!==null&&b!==null?a-b:null;
function makeQuarter(current:FinancialStatement,previous?:FinancialStatement):FinancialStatement|null {
 if(current.basis==='quarter'||fiscalQuarter(current.period)===1)return {...current,basis:'quarter'};
 if(!previous||previous.basis!=='cumulative'||previous.period!==current.period-1)return null;
 return {...current,basis:'quarter',revenue:difference(current.revenue,previous.revenue),
  gross:difference(current.gross,previous.gross),operating:difference(current.operating,previous.operating),
  net:difference(current.net,previous.net),eps:difference(current.eps,previous.eps),roe:null};
}
function rates(row:FinancialStatement):Rates {
 const revenue=row.revenue;
 const ratio=(amount:number|null)=>revenue!==null&&revenue>0&&amount!==null?100*amount/revenue:null;
 return {gross:ratio(row.gross),operating:ratio(row.operating),net:ratio(row.net)};
}
function compare(current:FinancialStatement,previous?:FinancialStatement|null){
 if(!previous||previous.basis!==current.basis)return null;
 const a=rates(current),b=rates(previous);
 if(!rateKeys.some(key=>a[key]!==null&&b[key]!==null))return null;
 return {gross:difference(a.gross,b.gross),operating:difference(a.operating,b.operating),net:difference(a.net,b.net)};
}
export function buildFinancialReport(rows:FinancialStatement[]):FinancialReport|null{
 if(!rows.length)return null;
 const byPeriod=new Map(rows.map(row=>[row.period,row])),period=Math.max(...byPeriod.keys()),latest=byPeriod.get(period);
 if(!latest)return null;
 const quarter=(p:number)=>{const row=byPeriod.get(p);return row?makeQuarter(row,byPeriod.get(p-1)):null;};
 const currentQuarter=quarter(period),priorQuarter=quarter(period-1);
 const lastYear=byPeriod.get(period-4),qoq=currentQuarter&&compare(currentQuarter,priorQuarter);
 const yoy=compare(latest,lastYear);
 const complete=(change:Rates|null)=>!!change&&rateKeys.every(key=>change[key]!==null);
 const useQuarter=!!currentQuarter&&(complete(qoq)||!complete(yoy)&&!!qoq);
 const current=useQuarter?currentQuarter!:latest,changes=useQuarter?qoq:yoy;
 const epsHistory=Array.from({length:4},(_,index)=>{
  const p=period-index,row=byPeriod.get(p);
  return {period:p,quarter:quarter(p)?.eps??null,cumulative:row?.basis==='cumulative'?row.eps:null};
 }).filter(row=>row.quarter!==null||row.cumulative!==null);
 return {symbol:latest.symbol,name:latest.name,market:latest.market,period,basis:current.basis,source:latest.source,
  rates:rates(current),changes,comparison:changes?(useQuarter?'qoq':'yoy'):null,comparisonPeriod:changes?period-(useQuarter?1:4):null,
  threeRatesUp:complete(changes)?rateKeys.every(key=>changes![key]!>0):null,
  cumulativeEps:latest.basis==='cumulative'?latest.eps:null,quarterEps:currentQuarter?.eps??null,
  net:current.net,bps:latest.bps,roe:current.roe,debtRatio:latest.debtRatio,epsHistory};
}
