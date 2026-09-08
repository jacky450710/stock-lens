const number=(value:unknown)=>{if(value===null||value===undefined||String(value).trim()==='')return null;const n=Number(value);return Number.isFinite(n)?n:null};
const byDate=(a:any,b:any)=>String(a?.date||'').localeCompare(String(b?.date||''));

export function summarizeChipDetail(marginRows:any[],shareholdingRows:any[],lendingRows:any[]){
 const margin=[...(marginRows||[])].sort(byDate).at(-1);
 const foreign=[...(shareholdingRows||[])].sort(byDate).at(-1);
 const previousForeign=[...(shareholdingRows||[])].sort(byDate).at(-2);
 const lending=[...(lendingRows||[])].sort(byDate),lendingDate=lending.at(-1)?.date;
 const latestLending=lending.filter(row=>row.date===lendingDate),lendingVolume=latestLending.reduce((sum,row)=>sum+(number(row.volume)||0),0);
 const weightedFee=lendingVolume?latestLending.reduce((sum,row)=>sum+(number(row.volume)||0)*(number(row.fee_rate)||0),0)/lendingVolume:null;
 const financeBalance=number(margin?.MarginPurchaseTodayBalance),financeYesterday=number(margin?.MarginPurchaseYesterdayBalance);
 const shortBalance=number(margin?.ShortSaleTodayBalance),shortYesterday=number(margin?.ShortSaleYesterdayBalance);
 const foreignShares=number(foreign?.ForeignInvestmentShares),previousForeignShares=number(previousForeign?.ForeignInvestmentShares);
 return {
  margin:margin?{date:margin.date,financeBalance,financeChange:financeBalance!==null&&financeYesterday!==null?financeBalance-financeYesterday:null,shortBalance,shortChange:shortBalance!==null&&shortYesterday!==null?shortBalance-shortYesterday:null,shortFinanceRatio:financeBalance&&shortBalance!==null?shortBalance/financeBalance*100:null,offsetLoanAndShort:number(margin.OffsetLoanAndShort)}:null,
  foreign:foreign?{date:foreign.date,ratio:number(foreign.ForeignInvestmentSharesRatio),shares:foreignShares,change:foreignShares!==null&&previousForeignShares!==null?foreignShares-previousForeignShares:null}:null,
  lending:lendingDate?{date:lendingDate,volume:lendingVolume,averageFee:weightedFee,transactions:latestLending.length}:null,
  source:'FinMind 個股融資融券、外資持股與借券成交資料'
 };
}
