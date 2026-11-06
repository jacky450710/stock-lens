/** Cache lifetime only; this does not replace dataset/signature validation. */
function record(value:unknown):Record<string,unknown>|null{return value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;}
export function incompleteInstitutional(value:unknown,depth=0):boolean{
 if(depth>6)return false;const r=record(value);if(!r)return false;
 if(typeof r.coverage==='number'&&typeof r.target==='number'&&r.coverage<r.target||typeof r.availableDays==='number'&&typeof r.expectedDays==='number'&&r.availableDays<r.expectedDays)return true;
 if(r.needsInstitutionalRefresh===true||Array.isArray(r.missingDates)&&r.missingDates.length>0)return true;
 for(const field of ['institutionalPeriods','windows'])if(Array.isArray(r[field])&&(r[field] as unknown[]).some(w=>{const p=record(w);return p&&[3,5,10,20,30,60].includes(Number(p.period))&&p.complete!==true;}))return true;
 if(Array.isArray(r.calendarDates)&&r.calendarDates.length&&Array.isArray(r.days)){
  const dates=new Set(r.days.map(d=>record(d)?.date));if(r.complete===false||r.calendarDates.some(d=>!dates.has(d)))return true;
 }
 const ds=record(record(r.datasets)?.institutional),resolved=record(r.resolvedInstitutionalData);
 return [r.data,r.history,r.flowAnalysis,ds?.value,resolved?.value].some(v=>incompleteInstitutional(v,depth+1));
}

/** Missing markets must reach Source again; individual official caches keep their rate limits. */
export function incompleteMarketData(value:unknown):boolean{
 if(incompleteInstitutional(value))return true;
 const root=record(value),data=record(root?.data)||root;if(!data||!Array.isArray(data.stocks))return false;
 if(Number(record(data.otcScan)?.missingCount)>0)return true;
 const coverage=record(data.marketCoverage),dates=record(data.marketDates);if(!coverage&&!dates)return false;
 return ['TWSE','TPEx'].some(m=>{const c=record(coverage?.[m]);return dates&&!dates[m]||coverage&&(!c||Number(c.count)===0||c.completeness==='unavailable');});
}
