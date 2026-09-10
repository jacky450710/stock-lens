export type LatestTradingDay<T>={date:string;data:T;checkedAt:string};
export function taipeiTradingCandidates(days=12){const base=new Date(Date.now()+8*60*60*1000);return Array.from({length:days},(_,offset)=>{const d=new Date(base);d.setUTCDate(d.getUTCDate()-offset);return d.toISOString().slice(0,10)})}
export const compactDate=(date:string)=>date.replaceAll('-','');
export async function latestValidTradingDay<T>(fetchDay:(compact:string)=>Promise<T>,valid:(data:T,requested:string)=>boolean,days=12):Promise<LatestTradingDay<T>>{let last:unknown;for(const date of taipeiTradingCandidates(days))try{const data=await fetchDay(compactDate(date));if(valid(data,date))return{date,data,checkedAt:new Date().toISOString()}}catch(error){last=error}throw last||Error('官方來源尚未提供最近有效交易日資料')}
