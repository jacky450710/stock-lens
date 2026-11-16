import {readSnapshot,writeSnapshot,snapshotKeys} from './server-snapshot';
import {parseTwseT86} from './institutional';
import {institutionalSource} from './institutional-source';
import catalog from './data/stocks.json';
export type InstitutionalMarket='TWSE'|'TPEx';
export const marketUniverse=(market:InstitutionalMarket)=>catalog.stocks.filter(s=>s.market===(market==='TWSE'?'上市':'上櫃')&&/^[1-9]\d{3}$/.test(s.id));
export function normalizeTwseDay(date:string,raw:any){
 if(String(raw?.date||'')!==date.replaceAll('-','')||raw?.stat!=='OK'||!Array.isArray(raw.data)||!raw.data.length)throw Error('TWSE_HISTORY_DATE_OR_SCHEMA_INVALID');
 const rows=parseTwseT86(raw).filter(r=>/^[1-9]\d{3}$/.test(r.id));
 if(!rows.length||rows.some(r=>r.date!==date)||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('TWSE_HISTORY_INVALID_RECORDS');
 const symbolIndex=raw.fields.indexOf('證券代號');
 if(symbolIndex<0)throw Error('TWSE_SYMBOL_FIELD_MISSING');
 const ids=new Set(rows.map(r=>r.id));
 const quarantine=raw.data.filter((r:any[])=>/^[1-9]\d{3}$/.test(String(r[symbolIndex]).trim())&&!ids.has(String(r[symbolIndex]).trim())).map((r:any[])=>({symbol:r[symbolIndex],raw:r,reason:'INVALID_ROW'}));
 const day={market:'TWSE',tradeDate:date,status:'READY',source:'TWSE T86',fetchedAt:new Date().toISOString(),recordCount:rows.length,sourceRecordCount:raw.data.length,scope:'ordinary-stock',excludedByScope:raw.data.length-rows.length-quarantine.length,completeness:'partial',rows,quarantine};
 return day;
}
export async function storeTwseDay(date:string,raw:any){
 const day=normalizeTwseDay(date,raw),rows=day.rows;
 await writeSnapshot('institutional-history:market:TWSE:'+date,day,date);
 if((await readSnapshot<any>('institutional-history:market:TWSE:'+date))?.data.recordCount!==rows.length)throw Error('TWSE_DAY_READBACK_FAILED');
 return day;
}
export async function backfillTwseDay(date:string){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw Error('INVALID_INSTITUTIONAL_DATE');
 const key='institutional-history:market:TWSE:'+date,old=(await readSnapshot<any>(key))?.data;
 if(old?.status==='READY')return {tradeDate:date,recordCount:old.recordCount,cached:true};
 if(old?.status==='NO_DATA')return {tradeDate:date,status:'NO_DATA',cached:true};
 const raw=await institutionalSource('TWSE',date);
 if(raw?.stat==='很抱歉，沒有符合條件的資料!'&&(!raw.data||raw.data.length===0)){
  await writeSnapshot(key,{market:'TWSE',tradeDate:date,status:'NO_DATA',response:raw},date);return {tradeDate:date,status:'NO_DATA'};
 }
 const day=await storeTwseDay(date,raw);return {tradeDate:date,recordCount:day.recordCount,cached:false,quarantine:day.quarantine.length};
}
export async function finalizeInstitutionalHistory(market:InstitutionalMarket){
 const prefix=`institutional-history:market:${market}:`,universe=marketUniverse(market);
 const keys=await snapshotKeys(prefix),states:any[]=[];
 for(let i=0;i<keys.length;i+=4)states.push(...(await Promise.all(keys.slice(i,i+4).map(k=>readSnapshot<any>(k)))).flatMap(s=>s?[s.data]:[]));
 const ready=states.filter(s=>s.status==='READY').sort((a,b)=>a.tradeDate.localeCompare(b.tradeDate)),latest=ready.at(-1)?.tradeDate;
 if(!latest)throw Error('NO_MARKET_READY_DATES');
 const checked=new Map(states.map(s=>[s.tradeDate,s]));const dates:string[]=[];
 for(let d=latest;dates.length<40;d=new Date(Date.parse(d+'T00:00:00Z')-86400000).toISOString().slice(0,10)){
  const day=checked.get(d);if(!day)break;
  if(day.status==='READY')dates.unshift(d);else if(day.status!=='NO_DATA')break;
 }
 const selected=dates.map(d=>checked.get(d));
 if(dates.length<40)throw Error(`INSTITUTIONAL_CALENDAR_INCOMPLETE:${market}:${dates.length}/40`);
 const generation=crypto.randomUUID(),buckets:Array<Record<string,any>>=Array.from({length:20},()=>({}));
 const maps=selected.map(d=>new Map(d.rows.map((r:any)=>[r.id,r])));
 const exceptions:any[]=[];let complete30D=0;
 for(const s of universe){
  const days=selected.flatMap((day,i)=>{const r:any=maps[i].get(s.id);return r?[{date:day.tradeDate,foreign:r.foreign,trust:r.trust,dealer:r.dealer,total:r.total,source:r.source,fetchedAt:day.fetchedAt,status:'VALID'}]:[]});
  const missingDates=dates.filter(d=>!days.some(r=>r.date===d));
  if(dates.slice(-30).every(d=>days.some(r=>r.date===d)))complete30D++;else exceptions.push({symbol:s.id,name:s.name,availableDays:days.length,missingDates,reason:'官方已保存日期缺此股票；新上市／停牌等原因未核實'});
  buckets[Number(s.id)%20][s.id]={days,missingDates};
 }
 for(let i=0;i<buckets.length;i++){
  const key=`institutional-history:${market}:index:${generation}:${i}`;await writeSnapshot(key,buckets[i],latest);
  const saved=await readSnapshot<any>(key);if(Object.keys(saved?.data||{}).length!==Object.keys(buckets[i]).length)throw Error('INSTITUTIONAL_INDEX_READBACK_FAILED');
 }
 const result={market,status:'READY',generation,latestDate:latest,dates,readyDates:dates.length,universe:universe.length,complete30D,coverage:100*complete30D/universe.length,exceptions,generatedAt:new Date().toISOString()};
 await writeSnapshot(`institutional-history:calendar:${market}`,result,latest);return result;
}
