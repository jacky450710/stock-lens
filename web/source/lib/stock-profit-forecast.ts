import {fiscalPeriod,fiscalQuarter,fiscalYear,type FinancialReport} from './financial-report';
import type {PublishedRevenue} from './nas-financial-reports';

type MonthRevenue=Pick<PublishedRevenue,'month'|'revenue'|'yoy'>;
type Range={low:number;mid:number;high:number};
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const monthIndex=(value:string)=>Number(value.slice(0,4))*12+Number(value.slice(5))-1;
const monthLabel=(index:number)=>`${Math.floor(index/12)}-${String(index%12+1).padStart(2,'0')}`;

export function stockProfitForecast({report,revenue,capital,shares,close}:{
 report?:FinancialReport|null;revenue:readonly MonthRevenue[];capital?:number|null;shares?:number|null;close?:number|null;
}){
 const byMonth=new Map<number,MonthRevenue>();
 for(const row of revenue){
  if(/^\d{4}-(0[1-9]|1[0-2])$/.test(row.month)&&finite(row.revenue)&&row.revenue>=0)byMonth.set(monthIndex(row.month),row);
 }
 const months=[...byMonth.keys()].sort((a,b)=>a-b),latestMonth=months.at(-1);
 const recent=latestMonth===undefined?[]:Array.from({length:6},(_,i)=>{
  const index=latestMonth-5+i,row=byMonth.get(index);
  return {month:monthLabel(index),revenue:row?.revenue??null,yoy:finite(row?.yoy)?row.yoy:null};
 });
 const unavailable={recent,estimate:null};
 if(!report||!Number.isSafeInteger(report.period)||!finite(capital)||capital<=0||!finite(shares)||shares<=0)return unavailable;
 const fourMargins=Array.from({length:4},(_,i)=>report.rateHistory?.find(row=>row.period===report.period-i)?.rates.net);
 if(!fourMargins.every(finite)||!months.length)return unavailable;
 const margins={low:Math.min(...fourMargins),mid:fourMargins.reduce((a,b)=>a+b,0)/4,high:Math.max(...fourMargins)};
 const sampleMonths=months.slice(-3),average=sampleMonths.length===3?sampleMonths.reduce((sum,month)=>sum+byMonth.get(month)!.revenue,0)/3:null;
 const period=report.period+1,year=fiscalYear(period),lastQuarter=fiscalPeriod(year,4);
 const estimateRevenue=(from:number,through:number)=>{
  let amount=0,reported=0;
  const estimated:string[]=[];
  for(let p=from;p<=through;p++){
   const start=fiscalYear(p)*12+(fiscalQuarter(p)-1)*3;
   for(let month=start;month<start+3;month++){
    const value=byMonth.get(month)?.revenue;
    if(value!==undefined){amount+=value;reported++;}
    else if(average!==null){amount+=average;estimated.push(monthLabel(month));}
    else return null;
   }
  }
  return {amount,reported,estimated};
 };
 const eps=(amount:number):Range=>({low:amount*margins.low/100/shares,mid:amount*margins.mid/100/shares,high:amount*margins.high/100/shares});
 const validRange=(range:Range)=>Object.values(range).every(finite)&&range.mid>0;
 const quarterRevenue=estimateRevenue(period,period);
 if(!quarterRevenue)return unavailable;
 const quarter=eps(quarterRevenue.amount);
 if(!validRange(quarter))return unavailable;
 // Use the actual YTD EPS once and project the remaining quarters to December.
 const ytd=fiscalYear(report.period)===year?report.cumulativeEps:0;
 const rest=estimateRevenue(period,lastQuarter);
 const fullYear=rest&&finite(ytd)?eps(rest.amount):null;
 if(fullYear&&finite(ytd)){
  fullYear.low+=ytd;
  fullYear.mid+=ytd;
  fullYear.high+=ytd;
  if(!validRange(fullYear))return unavailable;
 }
 const pe=fullYear&&finite(close)&&close>0?close/fullYear.mid:null;
 return {recent,estimate:{period,year,quarter,fullYear,pe:finite(pe)?pe:null,margins,
  ytd:finite(ytd)?ytd:null,quarterRevenue,average,sampleMonths:sampleMonths.map(monthLabel),projectedQuarters:lastQuarter-period+1}};
}
