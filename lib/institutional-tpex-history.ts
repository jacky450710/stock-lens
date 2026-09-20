import {parseTpex} from './institutional';
import {readSnapshot,writeSnapshot,snapshotKeys} from './server-snapshot';
import {requestMarketJSON} from './upstream-data';
import catalog from './data/stocks.json';
export const tpexUniverse=catalog.stocks.filter(s=>s.market==='上櫃'&&/^[1-9]\d{3}$/.test(s.id));
const prefix='institutional-history:market:TPEx:';
export const tpexCalendarKey='institutional-history:calendar:TPEx';
export function tpexHistoryURL(date:string){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||new Date(date).toISOString().slice(0,10)!==date)throw Error('INVALID_INSTITUTIONAL_DATE');
 const url=new URL('https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade');
 url.search=new URLSearchParams({date:date.replaceAll('-','/'),type:'Daily',response:'json'}).toString();return url;
}
export async function storeTpexDay(date:string,raw:any){
 const actual=String(raw?.date||'').replaceAll('/','');
 if(actual!==date.replaceAll('-',''))throw Error('TPEX_HISTORY_DATE_MISMATCH');
 const table=raw.tables?.[0];
 if(raw.stat!=='ok'||!Array.isArray(table?.data)||!table.data.length)throw Error('TPEX_HISTORY_NO_CONFIRMED_DATA: '+JSON.stringify(raw).slice(0,1000));
 const rows=parseTpex(raw).filter(r=>/^[1-9]\d{3}$/.test(r.id));
 if(Number(table.totalCount)!==table.data.length)throw Error('TPEX_HISTORY_PAGINATION_INCOMPLETE');
 if(!rows.length||rows.some(r=>r.date!==date))throw Error('TPEX_HISTORY_EMPTY_OR_MIXED_DATE');
 const ids=new Set(rows.map(r=>r.id));if(ids.size!==rows.length)throw Error('TPEX_DUPLICATE_SYMBOL');
 const quarantine=table.data.filter((r:any[])=>/^[1-9]\d{3}$/.test(String(r[0]))&&!ids.has(String(r[0]))).map((r:any[])=>({symbol:r[0],reason:'INVALID_ROW_OR_ACCOUNTING',raw:r}));
 const day={market:'TPEx',tradeDate:date,status:'READY',source:tpexHistoryURL(date).toString(),fetchedAt:new Date().toISOString(),recordCount:rows.length,rows,quarantine};
 await writeSnapshot(prefix+date,day,date);
 const saved=await readSnapshot<any>(prefix+date);if(saved?.data.recordCount!==rows.length)throw Error('TPEX_DAY_READBACK_MISMATCH');
 return day;
}
// One whole-market date per explicit maintenance refresh. Ordinary stock reads never call upstream.
export async function backfillTpexDay(date:string){
 const old=await readSnapshot<any>(prefix+date);if(old?.data.status==='NO_DATA')return {tradeDate:date,status:'NO_DATA',cached:true};
 if(old?.data.status==='READY')return {tradeDate:date,recordCount:old.data.recordCount,cached:true};
 const url=tpexHistoryURL(date);
 const raw=await requestMarketJSON(url,{symbol:'market',market:'TPEx'},{Accept:'application/json','User-Agent':'Mozilla/5.0 (compatible; StockLens/1.0)',Referer:'https://www.tpex.org.tw/'});
 if(String(raw?.date||'').replaceAll('/','')===date.replaceAll('-','')&&((raw?.stat==='ok'&&Array.isArray(raw.tables)&&raw.tables.every((t:any)=>Array.isArray(t.data)&&t.data.length===0))||raw?.stat==='查無資料'||raw?.stat==='很抱歉，沒有符合條件的資料!')){await writeSnapshot(prefix+date,{tradeDate:date,status:'NO_DATA',response:raw},date);return {tradeDate:date,status:'NO_DATA'};}
 const day=await storeTpexDay(date,raw);return {tradeDate:date,recordCount:day.recordCount,cached:false,quarantine:day.quarantine.length};
}
export async function readTpexDay(date:string){return (await readSnapshot<any>(prefix+date))?.data??null}
export async function finalizeTpexHistory(){
 const keys=await snapshotKeys(prefix),states:any[]=[];
 for(let i=0;i<keys.length;i+=4)states.push(...(await Promise.all(keys.slice(i,i+4).map(k=>readSnapshot<any>(k)))).flatMap(s=>s?[s.data]:[]));
 const ready=states.filter(s=>s.status==='READY').sort((a,b)=>a.tradeDate.localeCompare(b.tradeDate)),latest=ready.at(-1)?.tradeDate;
 if(!latest)throw Error('NO_TPEX_READY_DATES');
 const checked=new Map(states.map(s=>[s.tradeDate,s]));const dates:string[]=[];
 for(let d=latest;dates.length<30;d=new Date(Date.parse(d+'T00:00:00Z')-86400000).toISOString().slice(0,10)){
  const day=checked.get(d);if(!day)break;
  if(day.status==='READY')dates.unshift(d);else if(day.status!=='NO_DATA')break;
 }
 const selected=dates.map(d=>checked.get(d));
 const generation=crypto.randomUUID(),buckets:Array<Record<string,any>>=Array.from({length:20},()=>({}));
 const maps=selected.map(d=>new Map(d.rows.map((r:any)=>[r.id,r])));
 const exceptions:any[]=[];let complete30D=0;
 for(const s of tpexUniverse){
  const days=selected.flatMap((day,i)=>{const r:any=maps[i].get(s.id);return r?[{date:day.tradeDate,foreign:r.foreign,trust:r.trust,dealer:r.dealer,total:r.total,source:r.source,fetchedAt:day.fetchedAt,status:'VALID'}]:[]});
  const missingDates=dates.filter(d=>!days.some(r=>r.date===d));
  if(dates.length===30&&!missingDates.length)complete30D++;else exceptions.push({symbol:s.id,name:s.name,availableDays:days.length,missingDates,reason:'官方已保存日期缺此股票；新上市／停牌等原因未核實'});
  buckets[Number(s.id)%20][s.id]={days,missingDates};
 }
 for(let i=0;i<buckets.length;i++){
  const key=`institutional-history:TPEx:index:${generation}:${i}`;await writeSnapshot(key,buckets[i],latest);
  const saved=await readSnapshot<any>(key);if(Object.keys(saved?.data||{}).length!==Object.keys(buckets[i]).length)throw Error('TPEX_INDEX_READBACK_FAILED');
 }
 const result={market:'TPEx',status:'READY',generation,latestDate:latest,dates,readyDates:dates.length,universe:tpexUniverse.length,complete30D,coverage:100*complete30D/tpexUniverse.length,exceptions,generatedAt:new Date().toISOString()};
 await writeSnapshot(tpexCalendarKey,result,latest);return result;
}
