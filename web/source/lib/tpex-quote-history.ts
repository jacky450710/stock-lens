import {officialPublicRead} from './official-public-read';
import {parseOfficialPriceMonth} from './official-price-history';
import {trustedAnalysisHistory} from './stock-analysis-data';
import {disclosureDate} from './fundamental-normalization';
import {validDate,latestCompletedDate,priceIntegrity} from './data-integrity';
const cache=new Map<string,{at:number;task:Promise<any[]>}>();
export function parseTpexMonth(raw:any,symbol:string,month:string,allowPartialRows=false){
 const date=disclosureDate(raw?.date),title=String(raw?.title||raw?.tables?.[0]?.title||''),declared=String(raw?.code||raw?.stockNo||'');
 if(String(raw?.stat).toUpperCase()!=='OK'||!date?.startsWith(month)||!(declared===symbol||new RegExp('(?:^|[^0-9])'+symbol+'(?:[^0-9]|$)').test(title)))throw Error('TPEX_HISTORY_IDENTITY_INVALID');
 const table=raw.tables?.find((t:any)=>t.fields?.includes('日期'))||raw;if(!Array.isArray(table.data)||table.data.length>31)throw Error('TPEX_HISTORY_SCHEMA_INVALID');
 const rows=parseOfficialPriceMonth(raw,month,'上櫃');if(rows.length!==table.data.length&&!allowPartialRows)throw Error('TPEX_HISTORY_ROW_LOSS');
 const change=table.fields.findIndex((f:string)=>['漲跌','漲跌價差'].includes(f.trim()));
 return rows.map((r:any)=>{if(!Number.isSafeInteger(r.volume)||!Number.isSafeInteger(r.turnoverValue)||r.turnoverValue<0)throw Error('TPEX_HISTORY_UNITS_INVALID');return {...r,id:symbol,symbol,market:'上櫃',providerChange:change<0?null:r.providerChange,sourceUrl:'https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingStock'};});
}
async function month(symbol:string,requested:string,allowPartialRows=false){const key=symbol+':'+requested+':'+allowPartialRows,hit=cache.get(key);if(hit&&Date.now()-hit.at<900000)return hit.task;
 const task=(async()=>{const url=new URL('https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingStock');url.search=new URLSearchParams({date:requested.replaceAll('-','/'),code:symbol,response:'json'}).toString();try{const raw=await officialPublicRead(url.toString(),'json',3500),rows=parseTpexMonth(raw,symbol,requested.slice(0,7),allowPartialRows);console.info(JSON.stringify({event:'tpex_history_month',symbol,requestedMonth:requested.slice(0,7),httpStatus:200,records:rows.length,firstDate:rows[0]?.date,lastDate:rows.at(-1)?.date,source:url.toString(),persisted:false}));return rows;}catch(e){console.warn(JSON.stringify({event:'tpex_history_month',symbol,requestedMonth:requested.slice(0,7),errorCode:e instanceof Error&&/^[A-Z0-9_]+$/.test(e.message)?e.message:'TPEX_HISTORY_UNAVAILABLE',httpStatus:e instanceof Error?Number(e.message.match(/HTTP_(\d{3})/)?.[1])||null:null,source:url.toString(),persisted:false}));cache.delete(key);throw e;}})();cache.set(key,{at:Date.now(),task});while(cache.size>64)cache.delete(cache.keys().next().value!);return task;}
export async function tpexOfficialHistory(symbol:string,through:string,full=true){if(!/^\d{4}$/.test(symbol)||!validDate(through)||through>latestCompletedDate())throw Error('TPEX_HISTORY_REQUEST_INVALID');const end=new Date(through+'T00:00:00Z'),months=Array.from({length:full?5:2},(_,i)=>new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth()-i,1)).toISOString().slice(0,10));let rows:any[]=[];for(let n=0;n<months.length;n+=2){rows.push(...(await Promise.all(months.slice(n,n+2).map(m=>month(symbol,m)))).flat());if(full&&rows.filter(r=>r.date<=through).length>=60)break;}rows=rows.filter(r=>r.date<=through).sort((a,b)=>a.date.localeCompare(b.date));if(new Set(rows.map(r=>r.date)).size!==rows.length||!rows.length||full&&rows.length<60)throw Error('TPEX_HISTORY_INCOMPLETE');return trustedAnalysisHistory(rows,symbol,'上櫃').map((r:any,i:number)=>({...r,providerChange:rows[i].providerChange}));}
/** Official disclosed change must agree with independently dated prior close.
 * Ex-rights/ex-dividend/reset markers never become numeric changes. */
export function tpexDatedReference(row:any,previous:any){if(!previous||previous.symbol!==row.symbol||previous.market!=='上櫃'||row.market!=='上櫃'||previous.date>=row.tradeDate||row.providerChange===null||!Number.isFinite(row.providerChange)||Math.abs(row.close-previous.close-row.providerChange)>1e-6)return row;return priceIntegrity({...row,previousClose:previous.close,previousTradeDate:previous.date,previousSource:previous.source,change:row.providerChange},{market:'上櫃',tradeDate:row.tradeDate});}
export async function tpexPreviousRows(symbol:string,date:string){const rows=await tpexOfficialHistory(symbol,date,false);return rows.filter(r=>r.date<date);}

export async function tpexMonthlyLatest(symbol:string,through:string){if(!/^\d{4}$/.test(symbol)||!validDate(through)||through>latestCompletedDate())throw Error('TPEX_HISTORY_REQUEST_INVALID');return (await month(symbol,through.slice(0,7)+'-01')).filter((r:any)=>r.date<=through);}

/** Long-window official fallback: first probe prevents13 redundant WAF/rate-limited requests.
 * Successful months remain in the existing bounded cache for later requests. */
export async function tpexOfficialLongHistory(symbol:string,through:string){
 if(!/^\d{4}$/.test(symbol)||!validDate(through)||through>latestCompletedDate())throw Error('TPEX_HISTORY_REQUEST_INVALID');
 const start=Date.now(),end=new Date(through+'T00:00:00Z'),months=Array.from({length:15},(_,i)=>new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth()-i,1)).toISOString().slice(0,10)),rows:{date:string;[key:string]:unknown}[]=[...await month(symbol,months[0],true)],issues:{month:string;errorCode:string}[]=[];let next=1,halt=false;
 await Promise.all(Array.from({length:4},async()=>{while(!halt&&next<months.length&&Date.now()-start<8500){const requested=months[next++];try{rows.push(...await month(symbol,requested,true));}catch(e){const code=e instanceof Error&&/^[A-Z0-9_]+$/.test(e.message)?e.message:'TPEX_HISTORY_UNAVAILABLE';issues.push({month:requested,errorCode:code});if(/HTTP_(?:403|429)|REDIRECT|HTML|RATE_LIMIT/.test(code))halt=true;}}}));
 const byDate=new Map(rows.filter(r=>r.date<=through).map(r=>[r.date,r])),bars=trustedAnalysisHistory([...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date)),symbol,'上櫃');if(!bars.length)throw Error('TPEX_HISTORY_EMPTY');return {bars,issues,complete:bars.length>=240};
}
