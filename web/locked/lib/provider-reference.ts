/** MIS y is the provider's same-session reference; it is not a dated prior candle. */
export function verifiedMisReference(row:{provider?:string;market?:string;symbol?:string;id?:string;tradeDate?:string;date?:string;price?:number;close?:number;providerReferenceEvidence?:{provider?:string;field?:string;symbol?:string;tradeDate?:string;reference?:number;close?:number}}){
 const e=row.providerReferenceEvidence;if(!e||row.provider!=='mis-personal'||!['上櫃','TPEx'].includes(row.market||'')||e.provider!=='TWSE MIS'||e.field!=='y'||e.symbol!==String(row.symbol||row.id)||e.tradeDate!==String(row.tradeDate||row.date)||!/^\d{4}-\d{2}-\d{2}$/.test(e.tradeDate||''))return null;
 const close=row.close??row.price,reference=e.reference;if(typeof close!=='number'||typeof reference!=='number'||!Number.isFinite(close)||!Number.isFinite(reference)||close<=0||reference<=0||e.close!==close||row.price!=null&&row.close!=null&&row.price!==row.close)return null;
 return {reference,change:close-reference,percent:(close-reference)/reference*100,referenceSource:'TWSE MIS y',referenceMethod:'mis-y',referenceTradeDate:e.tradeDate,verificationStatus:'verified-provider-reference'};
}
