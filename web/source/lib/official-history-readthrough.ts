import {parseOfficialPriceMonth} from './official-price-history';
import {trustedAnalysisHistory} from './stock-analysis-data';
import {validDate} from './data-integrity';
/** Bounded official read-through when neither published stock nor detail has history.
 * No DB, background task, retry, third-party key or adjusted/intraday construction. */
const entries=new Map<string,{until:number;task:Promise<any[]>}>();
let active=0;
export async function officialHistoryReadthrough(symbol:string,through:string,request:typeof fetch=fetch){
 if(!/^\d{4}$/.test(symbol)||!validDate(through))throw Error('OFFICIAL_HISTORY_REQUEST_INVALID');
 const scope=symbol+':'+through,hit=entries.get(scope);if(hit&&hit.until>Date.now())return hit.task;
 if(active>=2)throw Error('OFFICIAL_HISTORY_BUSY');
 active++;
 const task=(async()=>{
  const end=new Date(through+'T00:00:00Z'),months=Array.from({length:4},(_,i)=>new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth()-i,1)).toISOString().slice(0,10));
  const all:any[]=[];
  for(let start=0;start<months.length;start+=2){
   const results=await Promise.all(months.slice(start,start+2).map(async month=>{
    const url=new URL('https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY');url.search=new URLSearchParams({date:month.replaceAll('-',''),stockNo:symbol,response:'json'}).toString();
    let response:Response;try{response=await request(url,{redirect:'manual',headers:{Accept:'application/json'},signal:AbortSignal.timeout(3500)});}catch(e){throw Error((e as Error)?.name==='TimeoutError'||(e as Error)?.name==='AbortError'?'OFFICIAL_HISTORY_TIMEOUT':'OFFICIAL_HISTORY_NETWORK_ERROR');}
    if(!response.ok){await response.body?.cancel();throw Error('OFFICIAL_HISTORY_HTTP_'+response.status);}
    if(!/application\/json/i.test(response.headers.get('content-type')||'')){await response.body?.cancel();throw Error('OFFICIAL_HISTORY_CONTENT_TYPE_INVALID');}
    const reader=response.body!.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let text='',bytes=0;
    try{for(;;){const r=await reader.read();if(r.done)break;bytes+=r.value.byteLength;if(bytes>100000)throw Error('OFFICIAL_HISTORY_BYTE_LIMIT');text+=decoder.decode(r.value,{stream:true});}text+=decoder.decode();}finally{await reader.cancel().catch(()=>{});}
    let value:any;try{value=JSON.parse(text);}catch{throw Error('OFFICIAL_HISTORY_JSON_INVALID');}
    if(value.stat!=='OK'||String(value.date)!==month.replaceAll('-','')||!new RegExp('(?:^|\\s)'+symbol+'(?:\\s|$)').test(value.title||'')||!Array.isArray(value.data)||value.data.length>31)throw Error('OFFICIAL_HISTORY_IDENTITY_INVALID');
    const rows=parseOfficialPriceMonth(value,month.slice(0,7),'上市');
    // A silently discarded malformed row must never become a successful history.
    if(rows.length!==value.data.length)throw Error('OFFICIAL_HISTORY_ROW_LOSS');
    const seen=new Set<string>();for(const row of rows){if(seen.has(row.date)||!Number.isSafeInteger(row.volume)||row.volume<0)throw Error('OFFICIAL_HISTORY_INVALID');seen.add(row.date);}
    return rows.filter((row:any)=>row.date<=through);
   }));all.push(...results.flat());
  }
  const rows=all.sort((a,b)=>a.date.localeCompare(b.date));
  if(rows.length<60||rows.at(-1)?.date!==through)throw Error('OFFICIAL_HISTORY_INCOMPLETE');
  return trustedAnalysisHistory(rows,symbol,'上市');
 })().catch(e=>{const entry=entries.get(scope);if(entry)entry.until=Date.now()+60000;throw e;}).finally(()=>{active--;});
 if(entries.size>=16)entries.delete(entries.keys().next().value!);entries.set(scope,{until:Date.now()+300000,task});return task;
}
