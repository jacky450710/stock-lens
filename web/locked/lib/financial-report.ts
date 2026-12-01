export const threeRatesStrategyName='🔥 三級火箭';
export const threeRatesStrategyDescription='三率三升 · 毛利／營益／淨利率同升';
export const cashFountainName='💰 現金噴泉';
export const cashFountainDescription='每股自由現金流連年或大幅成長';
export type CashFlowPeriod={period:number;perShare:number|null;operatingThousands:number;investingThousands:number;capexThousands?:number};
export type CashFlowSummary={cashFountain:boolean|null;changePerShare:number|null;history:CashFlowPeriod[]};

export type FinancialMarket = 'TWSE' | 'TPEx';
export type FinancialBasis = 'quarter' | 'cumulative';
export type FinancialStatement = {
 symbol:string; name:string; market:FinancialMarket; period:number; basis:FinancialBasis; source:string;
 revenue:number|null; gross:number|null; operating:number|null; net:number|null; eps:number|null;
 bps:number|null; roe:number|null; debtRatio:number|null;
};
const rateKeys=['gross','operating','net'] as const;
export type RateKey=typeof rateKeys[number];
export type Rates=Record<RateKey,number|null>;
export type FinancialReport = {
 symbol:string; name:string; market:FinancialMarket; period:number; basis:FinancialBasis; source:string;
 rates:Rates; changes:Rates|null; comparison:'qoq'|'yoy'|null; comparisonPeriod:number|null; threeRatesUp:boolean|null;
 cumulativeEps:number|null; quarterEps:number|null; net:number|null; bps:number|null; roe:number|null; debtRatio:number|null;
 epsHistory:{period:number;quarter:number|null;cumulative:number|null;cumulativeBasis?:'reported'|'summed'}[];
 rateHistory?:{period:number;rates:Rates;changes:Rates|null;cumulativeRates?:Rates|null;pretax?:number|null;cumulativePretax?:number|null;netIncome?:number|null;revenue?:number|null}[];
};

export type FinancialScreenMetric=Pick<FinancialReport,'symbol'|'name'|'market'|'period'|'changes'|'comparison'|'threeRatesUp'|'rates'|'cumulativeEps'|'quarterEps'>;

export const fiscalPeriod=(year:number,quarter:number)=>year*4+quarter-1;
export const fiscalYear=(period:number)=>Math.floor(period/4);
export const fiscalQuarter=(period:number)=>period%4+1;
export const financialPeriodLabel=(period:number)=>fiscalYear(period)+' Q'+fiscalQuarter(period);
export function cashFlowPeriodLabel(period:number){
 return fiscalQuarter(period)===4?String(fiscalYear(period)):financialPeriodLabel(period)+' TTM';
}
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
/** Keep each income statement intact when there are multiple sources for a fiscal period. */
function byCoverage(rows:FinancialStatement[]){
 const best=new Map<number,FinancialStatement>();
 const coverage=(row:FinancialStatement)=>[row.revenue,row.gross,row.operating,row.net,row.eps].filter(n=>n!==null).length;
 for(const row of rows){
  const previous=best.get(row.period);
  if(!previous||coverage(row)>coverage(previous))best.set(row.period,row);
 }
 return best;
}
export function buildFinancialReport(rows:FinancialStatement[]):FinancialReport|null{
 if(!rows.length)return null;
 const whole=byCoverage(rows.filter(row=>row.basis==='cumulative'));
 const quarters=byCoverage(rows.filter(row=>row.basis==='quarter'));
 const period=Math.max(...whole.keys(),...quarters.keys());
 const quarter=(p:number)=>{
  const direct=quarters.get(p),reported=whole.get(p),derived=reported?makeQuarter(reported,whole.get(p-1)):null;
  if(!direct)return derived;
  if(!derived)return direct;
  // Prefer the directly reported single quarter when coverage is equal.
  return byCoverage([direct,derived]).get(p)!;
 };
 const cumulativeEps=(p:number)=>{
  const reported=whole.get(p)?.eps;
  if(reported!=null)return {eps:reported,basis:'reported' as const};
  const count=fiscalQuarter(p);
  const parts=Array.from({length:count},(_,i)=>quarter(p-i)?.eps??null);
  if(parts.some(eps=>eps===null))return {eps:null,basis:undefined};
  return {eps:parts.reduce<number>((sum,eps)=>sum+(eps??0),0),basis:'summed' as const};
 };
 const latestQuarter=quarter(period);
 // A partial single quarter with no computable rates must not displace the published YTD metrics.
 const useQuarter=latestQuarter&&Object.values(rates(latestQuarter)).some(value=>value!==null);
 const current=(useQuarter?latestQuarter:whole.get(period)||latestQuarter)!;
 const qoq=latestQuarter?compare(latestQuarter,quarter(period-1)):null;
 const changes=useQuarter?qoq:compare(current,whole.get(period-4));
 const hasQoq=!!qoq&&rateKeys.every(key=>qoq[key]!==null);
 const epsHistory=Array.from({length:12},(_,index)=>{
  const p=period-index,cumulative=cumulativeEps(p);
  return {period:p,quarter:quarter(p)?.eps??null,cumulative:cumulative.eps,cumulativeBasis:cumulative.basis};
 }).filter(row=>row.quarter!==null||row.cumulative!==null);
 const rateHistory=Array.from({length:12},(_,index)=>{
  const p=period-index,row=quarter(p),reported=whole.get(p);
  const parts=Array.from({length:fiscalQuarter(p)},(_,i)=>quarter(p-i));
  let cumulativeRates=reported?rates(reported):null;
  if(!cumulativeRates&&row&&parts.every(part=>part?.source===row.source)){
   const total=(key:'revenue'|RateKey)=>parts.every(part=>part?.[key]!=null)
    ?parts.reduce((sum,part)=>sum+part![key]!,0):null;
   cumulativeRates=rates({...row,revenue:total('revenue'),gross:total('gross'),operating:total('operating'),net:total('net')});
  }
  const single=row?rates(row):{gross:null,operating:null,net:null};
  return {period:p,rates:single,cumulativeRates,changes:row?compare(row,quarter(p-1)):null,netIncome:row?.net??null,revenue:row?.revenue??null};
 }).filter(row=>row.netIncome!==null||row.revenue!==null||[row.rates,row.cumulativeRates].some(values=>values&&Object.values(values).some(value=>value!==null)));
 const latest=whole.get(period)||current;
 return {symbol:latest.symbol,name:latest.name,market:latest.market,period,basis:current.basis,source:current.source,
  rates:rates(current),changes,comparison:changes?(useQuarter?'qoq':'yoy'):null,comparisonPeriod:changes?period-(useQuarter?1:4):null,
  threeRatesUp:hasQoq?rateKeys.every(key=>qoq![key]!>0):null,
  cumulativeEps:cumulativeEps(period).eps,quarterEps:latestQuarter?.eps??null,
  net:current.net,bps:latest.bps,roe:current.roe,debtRatio:latest.debtRatio,epsHistory,rateHistory};
}
