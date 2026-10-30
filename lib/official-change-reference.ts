/** Exact decimal subtraction. This reference is NOT an independently dated prior close. */
function units(v:unknown){
 if(typeof v!=='string'&&typeof v!=='number')return null;
 const s=String(v).trim().replace(/[＋]/g,'+').replace(/[−－]/g,'-');
 if(s.length>32)return null;
 if(!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,6})?$/.test(s))return null;
 const n=s.replaceAll(',',''),negative=n.startsWith('-'),[whole,part='']=n.replace(/^[+-]/,'').split('.');
 const value=BigInt(whole)*BigInt(1000000)+BigInt(part.padEnd(6,'0'));return negative?-value:value;
}
type OfficialChangeRow = Record<string,unknown> & {officialChangeEvidence?: {source?:unknown;field?:unknown;symbol?:unknown;tradeDate:string;close?:unknown;change?:unknown}};
export function verifiedOfficialChange(row:OfficialChangeRow){
 const e=row.officialChangeEvidence;
 if(row.id&&row.symbol&&String(row.id)!==String(row.symbol))return null;
 if(row.price!=null&&row.close!=null&&units(row.price)!==units(row.close))return null;
 if(!e||!['上櫃','TPEx'].includes(row.market as string)||e.source!=='TPEx 每日收盤 OpenAPI'||e.field!=='Change'||e.symbol!==String(row.symbol||row.id)||e.tradeDate!==String(row.tradeDate||row.date)||!/^\d{4}-\d{2}-\d{2}$/.test(e.tradeDate))return null;
 const close=units(e.close),change=units(e.change),actual=units(row.close??row.price);
 if(close===null||change===null||actual!==close||close<=BigInt(0))return null;
 const reference=close-change;if(reference<=BigInt(0)||reference>BigInt(Number.MAX_SAFE_INTEGER))return null;
 return {reference:Number(reference)/1e6,change:Number(change)/1e6,percent:Number(change)/Number(reference)*100,referenceSource:e.source,referenceMethod:'official-change' as const,referenceTradeDate:e.tradeDate,providerChange:Number(change)/1e6,verificationStatus:'verified-official-change'};
}
