/** Calendar months and comparisons, never row-count based completeness. Money is TWD. */
export function revenueMonths(anchor:string,count=24){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(anchor)||!Number.isInteger(count)||count<1||count>36)throw Error('REVENUE_RANGE_INVALID');
 const [y,m]=anchor.split('-').map(Number);return Array.from({length:count},(_,i)=>new Date(Date.UTC(y,m-1-i,1)).toISOString().slice(0,7)).reverse();
}
export function revenueWindow(input:any[],symbol:string,anchor:string){
 const expectedMonths=revenueMonths(anchor),byMonth=new Map<string,any>();
 for(const r of input){if(r.symbol!==symbol||!expectedMonths.includes(r.month)||!Number.isSafeInteger(r.revenue)||r.revenue<0||r.verified!==true||!r.source||!Number.isFinite(Date.parse(r.fetchedAt)))throw Error('REVENUE_ROW_INVALID');const old=byMonth.get(r.month);if(old&&old.revenue!==r.revenue)throw Error('REVENUE_MONTH_CONFLICT');byMonth.set(r.month,r);}
 const pct=(a:number,b:any)=>Number.isSafeInteger(b)&&b>0?(a/b-1)*100:null;
 const rows=[...byMonth.values()].sort((a,b)=>a.month.localeCompare(b.month)).map(r=>{const previous=revenueMonths(r.month,2)[0],lastYear=`${Number(r.month.slice(0,4))-1}-${r.month.slice(5)}`,prev=byMonth.get(previous)?.revenue??r.priorMonthRevenue,year=byMonth.get(lastYear)?.revenue??r.priorYearRevenue;return {...r,yearMonth:r.month,mom:pct(r.revenue,prev)??(Number.isFinite(r.reportedMom)?r.reportedMom:null),yoy:pct(r.revenue,year)??(Number.isFinite(r.reportedYoy)?r.reportedYoy:null),momBasis:byMonth.has(previous)?'verified-month':'official-comparative-amount',yoyBasis:byMonth.has(lastYear)?'verified-month':'official-comparative-amount'};});
 const missingMonths=expectedMonths.filter(m=>!byMonth.has(m));
 const periods=[3,6,12,24].map(n=>{const months=expectedMonths.slice(-n),subset=rows.filter(r=>months.includes(r.month)),complete=subset.length===n;return {months:n,from:months[0],through:anchor,availableMonths:subset.length,complete,total:complete?subset.reduce((s,r)=>s+r.revenue,0):null};});
 return {symbol,anchor,expectedMonths,rows,missingMonths,complete:!missingMonths.length,status:missingMonths.length?'partial':'complete',periods,persisted:false};
}
