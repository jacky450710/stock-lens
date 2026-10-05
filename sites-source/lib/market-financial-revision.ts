// Content identity excludes request timestamps, never dates/financial values.
// A new official check still runs; only identical derived-data writes are skipped.
export async function financialRevision(rows:any[],kind:'quotes'|'institutions'){
 const keys=kind==='quotes'?['symbol','name','tradeDate','open','high','low','close','previousClose','change','changePercent','volume','turnoverValue']:['id','name','date','foreign','trust','dealer','total'];
 const values=rows.map(r=>keys.map(k=>r[k]??null)).sort((a,b)=>String(a[0]).localeCompare(String(b[0])));
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(values)));
 return [...new Uint8Array(hash)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
export async function sessionFinancialRevision(day:any){
 const values=await Promise.all([financialRevision(day.twDaily?.rows||[],'quotes'),financialRevision(day.twInstitutional||[],'institutions'),financialRevision(day.tpexDaily||[],'quotes'),financialRevision(day.tpexInstitutional||[],'institutions')]);
 return JSON.stringify([day.date,!!day.coverage?.twse,!!day.coverage?.tpex,...values]);
}
