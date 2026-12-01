import {fiscalPeriod,fiscalQuarter,fiscalYear,type CashFlowSummary,type FinancialReport} from './financial-report';
import type {PublishedRevenue} from './nas-financial-reports';
import {percentile} from './peer-pe';

export type ForecastRevenue=Pick<PublishedRevenue,'month'|'revenue'> & Partial<Pick<PublishedRevenue,'yoy'|'cumRevenue'|'cumYoy'>> & {priorYearRevenue?:number|null};
export type ForecastRange={low:number;mid:number;high:number};
export type ForecastBar={date:string;close:number;volume?:number|null;volumeBasis?:string|null};
type ForecastFlow={date:string;foreign:number;trust:number;dealer:number;total:number};
export type QuarterClose={month:string;close:number};
export type ForwardPeer={symbol:string;market:'TWSE'|'TPEx';eps:number;year:number};
export type PeerClose={symbol:string;market:string;date:string;close:number|null};
export type GrowthValuationInputs={
 revenue:ForecastRevenue[];report:FinancialReport|null;capital:number|null;shares:number|null;cashFlow:CashFlowSummary|null;
 close:{date:string;price:number}|null;closes:QuarterClose[];bars:ForecastBar[];peerGroup:string|null;peers:ForwardPeer[];
};
export const GROWTH_SCENARIOS=['conservative','base','optimistic'] as const;
export type GrowthScenario=(typeof GROWTH_SCENARIOS)[number];
export type GrowthScenarioGroup='momentum'|'preset';
export const SCENARIO_SPREAD=10;
const PRESET_GROWTH=[10,20,30] as const;

const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const positive=(value:unknown):value is number=>finite(value)&&value>0;
const sum=(values:number[])=>values.reduce((total,value)=>total+value,0);
const monthIndex=(value:string)=>Number(value.slice(0,4))*12+Number(value.slice(5))-1;
const monthLabel=(index:number)=>`${Math.floor(index/12)}-${String(index%12+1).padStart(2,'0')}`;
const monthValid=(month:string)=>/^\d{4}-(0[1-9]|1[0-2])$/.test(month);
const growth=(latest:unknown,previous:unknown)=>finite(latest)&&positive(previous)?100*(latest-previous)/previous:null;
const scaled=(range:ForecastRange,factor:number)=>({low:range.low*factor,mid:range.mid*factor,high:range.high*factor});
export const FORECAST_GROWTH_BOUNDS={min:-30,max:50};
export const GROWTH_VALUATION_DATASET='growth-valuation';

export function stockProfitForecast({report,revenue,capital,shares,asOf}:{
 report?:FinancialReport|null;revenue:readonly ForecastRevenue[];capital?:number|null;shares?:number|null;asOf:string;
}){
 const year=Number(asOf.slice(0,4)),asOfMonth=monthIndex(asOf.slice(0,7));
 const byMonth=new Map<number,ForecastRevenue>();
 for(const row of revenue){
  if(monthValid(row.month)&&finite(row.revenue)&&row.revenue>=0&&monthIndex(row.month)<=asOfMonth)byMonth.set(monthIndex(row.month),row);
 }
 const latestMonth=Math.max(...byMonth.keys());
 const contiguous=(last:number,count:number)=>Array.from({length:count},(_,i)=>byMonth.get(last-count+1+i)?.revenue);
 const total=(last:number,count:number)=>{
  const values=contiguous(last,count);
  return values.every(finite)?sum(values):null;
 };
 const previous=(month:number)=>{
  const row=byMonth.get(month),actual=byMonth.get(month-12)?.revenue??row?.priorYearRevenue;
  if(finite(actual))return {amount:actual,approximate:false};
  // Published YoY is rounded. Reconstruct individual prior-year amounts only when needed, then weight by revenue.
  const estimated=row&&positive(row.revenue)&&finite(row.yoy)&&row.yoy>-100?row.revenue/(1+row.yoy/100):null;
  return {amount:finite(estimated)?estimated:null,approximate:finite(estimated)};
 };
 const recent=Number.isFinite(latestMonth)?Array.from({length:6},(_,i)=>{
  const index=latestMonth-5+i,row=byMonth.get(index);
  return {month:monthLabel(index),revenue:row?.revenue??null,yoy:finite(row?.yoy)?row.yoy:growth(row?.revenue,previous(index).amount)};
 }):[];
 const cumulativeAt=(month:number)=>{
  const value=byMonth.get(month)?.cumRevenue;
  return finite(value)&&value>=0?value:total(month,month%12+1);
 };
 // Use a directly reported cumulative amount at December when the trailing window is a fiscal year.
 const trailingAt=(month:number)=>month%12===11?cumulativeAt(month):total(month,12);
 const latest=byMonth.get(latestMonth);
 const cumulativeYoY=finite(latest?.cumYoy)?latest.cumYoy:growth(cumulativeAt(latestMonth),cumulativeAt(latestMonth-12));
 const trailingRevenue=trailingAt(latestMonth),baseRevenue=trailingAt(latestMonth-36);
 const cagr=positive(trailingRevenue)&&positive(baseRevenue)?100*((trailingRevenue/baseRevenue)**(1/3)-1):null;
 const priorSix=Array.from({length:6},(_,i)=>previous(latestMonth-i)),priorAmounts=priorSix.map(row=>row.amount);
 const sixMonthYoY=priorAmounts.every(finite)?growth(total(latestMonth,6),sum(priorAmounts)):null;
 const sixMonthApproximate=sixMonthYoY!==null&&priorSix.some(row=>row.approximate);
 const quarterlyEps=new Map(report?.epsHistory?.map(row=>[row.period,row.quarter]));
 if(report&&finite(report.quarterEps))quarterlyEps.set(report.period,report.quarterEps);
 const eps4=report?Array.from({length:4},(_,i)=>quarterlyEps.get(report.period-i)):[];
 const trailingEps=eps4.length===4&&eps4.every(finite)?sum(eps4):null;
 const prevYearQ4=fiscalPeriod(year-1,4);
 const priorReported=report?.period===prevYearQ4?report.cumulativeEps:report?.epsHistory?.find(row=>row.period===prevYearQ4)?.cumulative;
 const priorEps=Array.from({length:4},(_,i)=>quarterlyEps.get(prevYearQ4-i));
 const priorYearEps=finite(priorReported)?priorReported:priorEps.every(finite)?sum(priorEps):null;
 const recentGross=report?Array.from({length:3},(_,i)=>report.rateHistory?.find(row=>row.period===report.period-i)?.rates.gross):[];
 const grossRising=recentGross.length===3&&recentGross.every(finite)?recentGross[0]>recentGross[1]&&recentGross[1]>recentGross[2]:null;
 const base={year,recent,cumulativeYoY,sixMonthYoY,sixMonthApproximate,cagr,grossRising,redLight:finite(cumulativeYoY)&&cumulativeYoY<0,
  peWarning:finite(priorYearEps)&&priorYearEps<0||finite(trailingEps)&&trailingEps<1};
 const unavailable={...base,estimate:null};
 if(!report||!Number.isSafeInteger(report.period)||!positive(capital)||!positive(shares)||trailingEps===null||
  report.period<fiscalPeriod(year-1,3)||report.period>fiscalPeriod(year,4))return unavailable;
 const fourMargins=Array.from({length:4},(_,i)=>report.rateHistory?.find(row=>row.period===report.period-i)?.rates.net);
 if(!fourMargins.every(finite))return unavailable;
 const margins={low:Math.min(...fourMargins),mid:sum(fourMargins)/4,high:Math.max(...fourMargins)};
 const previousYear=fiscalYear(report.period)<year;
 const ytd=previousYear?0:report.cumulativeEps;
 if(!finite(ytd))return unavailable;

 const lastReportedMonth=latestMonth>=year*12?latestMonth:year*12-1;
 const reportedRevenue=lastReportedMonth<year*12?0:cumulativeAt(lastReportedMonth);
 const remainingMonths=year*12+11-lastReportedMonth;
 const latestThree=contiguous(latestMonth,3),average=latestThree.every(finite)?sum(latestThree)/3:null;
 const annualRevenue=reportedRevenue!==null&&(remainingMonths===0||average!==null)?reportedRevenue+remainingMonths*(average??0):null;
 const monthsInFiledEps=previousYear?0:fiscalQuarter(report.period)*3;
 const filedRevenue=monthsInFiledEps===0?0:cumulativeAt(year*12+monthsInFiledEps-1);
 // Preserve reported EPS for those quarters. Apply the modeled margin only to revenue outside the filings.
 const remainingRevenue=monthsInFiledEps===12?0:
  lastReportedMonth>=year*12+monthsInFiledEps-1&&annualRevenue!==null&&filedRevenue!==null&&annualRevenue>=filedRevenue
   ?annualRevenue-filedRevenue:null;
 if(remainingRevenue===null)return unavailable;
 const fullYear={low:ytd+remainingRevenue*margins.low/100/shares,mid:ytd+remainingRevenue*margins.mid/100/shares,
  high:ytd+remainingRevenue*margins.high/100/shares};
 if(!Object.values(fullYear).every(finite))return unavailable;
 return {...base,estimate:{fullYear,margins,ytd,reportedRevenue,remainingMonths,average,annualRevenue,remainingRevenue,shares}};
}

export function capitalExpansion(cashFlow:CashFlowSummary|null|undefined,capital:number|null|undefined,asOf:string){
 if(!positive(capital))return null;
 const [year,month]=asOf.split('-').map(Number),lastCompleted=fiscalPeriod(year,Math.ceil(month/3))-1;
 const row=(cashFlow?.history||[]).filter(row=>row.period<=lastCompleted&&finite(row.capexThousands))
  .sort((a,b)=>b.period-a.period)[0];
 if(!row||row.capexThousands===undefined)return null;
 const amount=Math.abs(row.capexThousands)*1000,ratio=100*amount/capital;
 return {period:row.period,amount,ratio,signal:ratio>=50?'高強度擴產':ratio>=30?'明顯擴產':null};
}

function historicalRange(report:FinancialReport|null|undefined,closes:readonly QuarterClose[]){
 const price=new Map(closes.map(row=>[row.month,row.close]));
 const values=(report?.epsHistory||[]).filter(row=>report&&row.period>report.period-12&&row.period<=report.period).flatMap(row=>{
  const month=monthLabel(fiscalYear(row.period)*12+fiscalQuarter(row.period)*3-1),close=price.get(month);
  // Annualize each profitable quarter on its own price / earnings basis.
  const pe=positive(close)&&positive(row.quarter)?close/(4*row.quarter):null;
  return positive(pe)?[pe]:[];
 }).sort((a,b)=>a-b);
 return values.length>=4?{low:percentile(values,.25),high:percentile(values,.75),count:values.length}:null;
}

function chipSignal(bars:readonly ForecastBar[],flows:readonly ForecastFlow[],asOf:string,price:number|null){
 const days=[...new Map(bars.filter(bar=>bar.date<=asOf&&positive(bar.close)).map(bar=>[bar.date,bar])).values()]
  .sort((a,b)=>a.date.localeCompare(b.date)).slice(-5);
 const aligned=days.length===5&&days.at(-1)?.date===asOf;
 const rows=new Map(flows.filter(row=>[row.foreign,row.trust,row.dealer,row.total].every(finite)).map(row=>[row.date,row]));
 const recent=aligned?days.map(bar=>rows.get(bar.date)):[];
 const available=recent.length===5&&recent.every((row):row is ForecastFlow=>!!row);
 const sums=available?{foreign:sum(recent.map(row=>row.foreign)),trust:sum(recent.map(row=>row.trust)),
  dealer:sum(recent.map(row=>row.dealer)),total:sum(recent.map(row=>row.total))}:null;
 const ma5=aligned?sum(days.map(row=>row.close))/5:null;
 const consecutive=available&&recent.slice(-3).every(row=>row.foreign<0);
 const opposing=!!sums&&sums.foreign<0&&sums.trust+sums.dealer>0;
 const last=days.at(-1);
 const comparableVolumes=aligned&&!!last?.volumeBasis&&days.every(row=>positive(row.volume)&&row.volumeBasis===last.volumeBasis);
 const volumeAverage=comparableVolumes?sum(days.slice(0,4).map(row=>row.volume!))/4:null;
 const breakdown=ma5!==null&&price!==null&&price<ma5&&price<days[3].close&&volumeAverage!==null&&last!.volume!>=1.5*volumeAverage;
 return {sums,ma5,reasons:[...(consecutive?['外資近 3 日連賣']:[]),...(opposing?['近 5 日外資賣超、土洋對作']:[]),
  ...(breakdown?['跌破 5 日均價，成交量達前 4 日均量 1.5 倍']:[])]};
}

export function growthValuation({base,report,close,asOf,external,quotes,group,scenario,rerated,bars,flows}:{
 base:ReturnType<typeof stockProfitForecast>;report?:FinancialReport|null;close?:number|null;asOf:string;
 external?:GrowthValuationInputs|null;quotes:readonly PeerClose[];group:GrowthScenarioGroup;scenario:GrowthScenario;rerated:boolean;
 bars:readonly ForecastBar[];flows:readonly ForecastFlow[];
}){
 const {year,estimate,sixMonthYoY,cagr,redLight}=base;
 const price=positive(close)?close:null,eps=estimate?.fullYear.mid??null;
 const drivers=[sixMonthYoY,cagr].filter(finite);
 const momentum=drivers.length?Math.min(...drivers):null;
 const bound=(rate:number)=>Math.min(FORECAST_GROWTH_BOUNDS.max,Math.max(FORECAST_GROWTH_BOUNDS.min,rate));
 const scenarios=GROWTH_SCENARIOS.map((id,i)=>{
  const revenueGrowth=group==='preset'?PRESET_GROWTH[i]:momentum===null?null:bound(momentum+(i-1)*SCENARIO_SPREAD);
  const revenue=estimate?.annualRevenue!=null&&revenueGrowth!==null?estimate.annualRevenue*(1+revenueGrowth/100):null;
  const nextEps=revenue!==null&&estimate?revenue*estimate.margins.mid/100/estimate.shares:null;
  return {id,revenueGrowth,revenue,eps:nextEps};
 });
 const next=scenarios.find(row=>row.id===scenario)?.eps??null;
 const currentValid=positive(eps)&&(next===null||positive(next)),ready=currentValid&&positive(next);
 const rawRate=ready?growth(next,eps):null;
 const rate=rawRate===null?null:Math.round(rawRate*1e8)/1e8;
 const lowBase=rate!==null&&(rate>100||eps!<1);
 const category=redLight?'等待修復':rate===null?null:lowBase?'低基期修復':rate>40?'爆發成長':
  rate>=15?'穩健中高成長':rate>0?'溫和成長':'成長停滯／衰退';
 const currentPE=currentValid&&price!==null?price/eps:null,nextPE=ready&&price!==null?price/next:null;

 const closes=new Map(quotes.filter(row=>row.date===asOf&&positive(row.close)).map(row=>[row.market+':'+row.symbol,row.close!]));
 const peers=(external?.peers||[]).filter(row=>row.year===year&&positive(row.eps)).flatMap(row=>{
  const price=closes.get(row.market+':'+row.symbol);
  return positive(price)?[{...row,pe:price/row.eps}]:[];
 }).sort((a,b)=>a.pe-b.pe);
 const peerMedian=peers.length>=2?percentile(peers.map(row=>row.pe),.5):null;
 const history=historicalRange(report,external?.closes||[]);
 const floor=history?(rerated?history.high:history.low):null;
 const ceiling=history&&peerMedian!==null?(rerated?peerMedian*.85:Math.min(history.high,peerMedian)):null;
 const multiples=floor!==null&&ceiling!==null&&ceiling>=floor?{low:floor,mid:(floor+ceiling)/2,high:ceiling}:null;
 const targets=currentValid&&multiples?{current:scaled(multiples,eps),next:positive(next)?scaled(multiples,next):null,
  stress:redLight?scaled(multiples,eps*.85):null}:null;
 const reference=targets?.stress??targets?.next??targets?.current;
 const position=price!==null&&reference?(price<reference.low?'低估':price<reference.mid?'合理偏低':price<=reference.high?'合理反映':
  price<=reference.high*1.2?'樂觀':'極度樂觀'):null;

 const useCagrForPeg=rate!==null&&rate>100;
 const pegGrowth=useCagrForPeg?cagr:rate;
 const peg=!redLight&&nextPE!==null&&positive(pegGrowth)?nextPE/pegGrowth:null;
 const pegValue=!redLight&&positive(next)&&ready&&positive(pegGrowth)?{low:.8*pegGrowth*next,mid:pegGrowth*next,high:1.2*pegGrowth*next}:null;
 const pegLabel=peg===null?null:peg<.8?'低估':peg<=1.2?'合理':'高估';
 const chips=chipSignal(bars,flows,asOf,price);
 const referencePE=redLight&&currentPE!==null?currentPE/.85:nextPE??currentPE;
 const distribution=referencePE!==null&&multiples!==null&&referencePE>multiples.high&&chips.reasons.length>0;
 return {scenarios,next,ready,rate,category,currentPE,nextPE,peerMedian,peers,history,floor,ceiling,multiples,
  targets,position,pegGrowth,useCagrForPeg,peg,pegValue,pegLabel,chips,distribution};
}
