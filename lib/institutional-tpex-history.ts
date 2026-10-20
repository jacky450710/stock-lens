import {TPEX_PUBLISHED_INSTITUTIONAL} from './tpex-official-published';
import {finalizeInstitutionalHistory} from './institutional-market-history';
import {parseTpex} from './institutional';
import {readSnapshot,writeSnapshot,snapshotKeys} from './server-snapshot';
import {institutionalSource} from './institutional-source';
import catalog from './data/stocks.json';
export const tpexUniverse=catalog.stocks.filter(s=>s.market==='上櫃'&&/^[1-9]\d{3}$/.test(s.id));
const prefix='institutional-history:market:TPEx:';
export const tpexCalendarKey='institutional-history:calendar:TPEx';
export function isTpexNoData(date:string,raw:any){
 if(String(raw?.date||'').replaceAll('/','')!==date.replaceAll('-','')||raw?.stat!=='ok'||!Array.isArray(raw.tables))return false;
 const tables=raw.tables.filter((t:any)=>t&&typeof t==='object'&&Object.keys(t).length>0);
 return tables.length>0&&tables.every((t:any)=>Array.isArray(t.fields)&&t.fields.includes('代號')&&Array.isArray(t.data)&&t.data.length===0&&Number(t.totalCount)===0);
}
export function tpexHistoryURL(date:string){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||new Date(date).toISOString().slice(0,10)!==date)throw Error('INVALID_INSTITUTIONAL_DATE');
 const url=new URL('https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade');
 url.search=new URLSearchParams({date:date.replaceAll('-','/'),type:'Daily',response:'json'}).toString();return url;
}
export function normalizeTpexDay(date:string,raw:any){
 const actual=String(raw?.date||'').replaceAll('/','');
 if(actual!==date.replaceAll('-',''))throw Error('TPEX_HISTORY_DATE_MISMATCH');
 const table=raw.tables?.[0];
 if(raw.stat!=='ok'||!Array.isArray(table?.data)||!table.data.length)throw Error('TPEX_HISTORY_NO_CONFIRMED_DATA: '+JSON.stringify(raw).slice(0,1000));
 const rows=parseTpex(raw).filter(r=>/^[1-9]\d{3}$/.test(r.id));
 if(Number(table.totalCount)!==table.data.length)throw Error('TPEX_HISTORY_PAGINATION_INCOMPLETE');
 if(!rows.length||rows.some(r=>r.date!==date))throw Error('TPEX_HISTORY_EMPTY_OR_MIXED_DATE');
 const ids=new Set(rows.map(r=>r.id));if(ids.size!==rows.length)throw Error('TPEX_DUPLICATE_SYMBOL');
 const quarantine=table.data.filter((r:any[])=>/^[1-9]\d{3}$/.test(String(r[0]))&&!ids.has(String(r[0]))).map((r:any[])=>({symbol:r[0],reason:'INVALID_ROW_OR_ACCOUNTING',raw:r}));
 const day={market:'TPEx',tradeDate:date,status:'READY',source:raw._publishedCsvSource===TPEX_PUBLISHED_INSTITUTIONAL?TPEX_PUBLISHED_INSTITUTIONAL:tpexHistoryURL(date).toString(),fetchedAt:new Date().toISOString(),recordCount:rows.length,rows,quarantine};
 return day;
}
export async function storeTpexDay(date:string,raw:any){
 const day=normalizeTpexDay(date,raw),rows=day.rows;
 await writeSnapshot(prefix+date,day,date);
 const saved=await readSnapshot<any>(prefix+date);if(saved?.data.recordCount!==rows.length)throw Error('TPEX_DAY_READBACK_MISMATCH');
 return day;
}
// One whole-market date per explicit maintenance refresh. Ordinary stock reads never call upstream.
export async function backfillTpexDay(date:string){
 const old=await readSnapshot<any>(prefix+date);if(old?.data.status==='NO_DATA')return {tradeDate:date,status:'NO_DATA',cached:true};
 if(old?.data.status==='READY')return {tradeDate:date,recordCount:old.data.recordCount,cached:true};
 tpexHistoryURL(date); // Validate before forwarding to the existing official-source proxy.
 const raw=await institutionalSource('TPEx',date);
 if(isTpexNoData(date,raw)){await writeSnapshot(prefix+date,{tradeDate:date,status:'NO_DATA',response:raw},date);return {tradeDate:date,status:'NO_DATA'};}
 const day=await storeTpexDay(date,raw);return {tradeDate:date,recordCount:day.recordCount,cached:false,quarantine:day.quarantine.length};
}
export async function readTpexDay(date:string){return (await readSnapshot<any>(prefix+date))?.data??null}
export const finalizeTpexHistory=()=>finalizeInstitutionalHistory('TPEx');
