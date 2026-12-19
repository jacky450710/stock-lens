/** Presentation only: never changes dates, completeness or unknown price values. */
export function heatmapStatus(snapshot:any,dates:any){
 const markets=['TWSE','TPEx'].map(m=>{const coverage=snapshot?.marketCoverage?.[m],observations=dates?.dates?.[m];const verifiedDates=Array.isArray(observations)?observations.filter(d=>typeof d==='string'):[];return {market:m,name:m==='TWSE'?'上市':'上櫃',date:verifiedDates.length?verifiedDates.join('／'):null,completeness:coverage?.completeness||'unverified',estimated:coverage?.estimatedCount>0,retainedCount:coverage?.retainedCount||0,count:coverage?.recordCount??coverage?.count??null};});
 const short=(date:string|null)=>date?date.replace(/\d{4}-/g,'').replaceAll('-','/'):'尚無資料';
 const label=markets.map(m=>m.name+' '+short(m.date)+(m.retainedCount?' 含最近可信舊資料':m.estimated?' 已更新（估算成交值）':'')).join('｜');
 const notice=snapshot?.upstreamUnavailable?'來源暫不可用':dates?.partial?'部分市場缺資料':dates?.mixed?'市場日期不同':markets.some(m=>m.completeness!=='complete')?'部分資料':null;
 return {label,notice,markets};
}
export function emptyIndustryMessage(eligibleCount:number,universeCount:number,coverageComplete:boolean){return eligibleCount?'':!universeCount?'行情資料不足，無法確認分類結果。':coverageComplete?'此篩選沒有符合條件的股票。':'目前可信資料中沒有符合項目；資料範圍尚未完整。';}
