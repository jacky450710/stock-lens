export const DATA_UPDATE_CONFIG={version:'premium-update-v24',timezone:'Asia/Taipei',leaseMs:90_000,retryBaseMs:60_000,retryMaxMs:3600_000,maxCalendarDays:366,perRequestSteps:1};
export const UPDATE_DATASETS=['price:TWSE','price:TPEx','institutional:TWSE','institutional:TPEx','derived:market','etf','replication'] as const;
export type UpdateDataset=typeof UPDATE_DATASETS[number];
export const nextCalendarDate=(date:string)=>new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString().slice(0,10);
export const retryDelay=(attempt:number)=>Math.min(DATA_UPDATE_CONFIG.retryMaxMs,DATA_UPDATE_CONFIG.retryBaseMs*2**Math.min(10,Math.max(0,attempt-1)));
export function recoveryDates(start:string,end:string,verifiedSessions:Set<string>,completed:Set<string>){
 const dates:string[]=[];for(let date=start;date<=end&&dates.length<DATA_UPDATE_CONFIG.maxCalendarDays;date=nextCalendarDate(date))if(verifiedSessions.has(date)&&!completed.has(date))dates.push(date);return dates;
}
export function publicUpdateState(rows:any[]){return rows.map(r=>({dataset:r.dataset,status:r.status,lastAttemptAt:r.lastAttemptAt||null,lastSuccessAt:r.lastSuccessAt||null,effectiveTradeDate:r.effectiveTradeDate||null,source:r.source||null,completeness:r.completeness||'unavailable',recovering:!!r.cursor&&r.cursor<=r.targetDate,nextRetryAt:r.nextRetryAt||null}));}
