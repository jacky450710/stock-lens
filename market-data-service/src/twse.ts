import {parseTwseMiIndex} from '../../lib/market-daily';
import {assertSnapshotIntegrity, latestCompletedDate, priceIntegrity, validDate} from '../../lib/data-integrity';
import {normalizeTradeDate} from '../../lib/canonical-market';
import {boundedText, HttpError, LIMITS} from './format';

export const twseUrl=(date:string)=>`https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${date.replaceAll('-','')}&type=ALLBUT0999&response=json`;
export function checkDate(date:string) {
  if(!validDate(date)||date>latestCompletedDate()) throw new HttpError(400,'TRADE_DATE_INVALID');
}
export function extractDay(payload:any,date:string,fixture=false) {
  checkDate(date);
  if(payload?.stat!=='OK'||normalizeTradeDate(String(payload.date||''))!==date) throw Error('OFFICIAL_DATE_OR_STATUS_INVALID');
  const table=[...(Array.isArray(payload.tables)?payload.tables:[]),{fields:payload.fields9,data:payload.data9}].find(t=>Array.isArray(t.fields)&&['證券代號','收盤價','成交金額'].every(f=>t.fields.includes(f)));
  if(!table||!Array.isArray(table.data)||table.data.length<(fixture?1:1000)||table.data.length>LIMITS.maxRows||!table.data.every((r:unknown)=>Array.isArray(r))) throw Error('OFFICIAL_ROW_COUNT_OR_SCHEMA_INVALID');
  for(const name of ['證券名稱','開盤價','最高價','最低價','成交股數','漲跌價差']) if(!table.fields.includes(name)) throw Error('OFFICIAL_HEADER_MISSING');
  return {fields:table.fields as string[],data:table.data as unknown[][]};
}
export function validateRows(fields:string[],raw:unknown[][],date:string,fixture=false) {
  const rows=parseTwseMiIndex({stat:'OK',date:date.replaceAll('-',''),tables:[{fields,data:raw}]},date);
  let excluded=0; const exclusions:{symbol:string;reason:string}[]=[];
  const valid=rows.flatMap(row=>{
    // Explicitly non-traded records are not fabricated into OHLC bars.
    if([row.open,row.high,row.low,row.close].every(v=>v===null)&&row.volume!==null&&row.volume>=0&&row.turnoverValue!==null&&row.turnoverValue>=0) {
      excluded++; exclusions.push({symbol:row.symbol,reason:'OFFICIAL_OHLC_UNAVAILABLE'}); return [];
    }
    if(row.turnoverValue===null||!Number.isFinite(row.turnoverValue)||row.turnoverValue<0||!Number.isSafeInteger(row.volume)) throw Error('TURNOVER_OR_VOLUME_INVALID');
    const {raw:_raw,...data}=row;
    // No dated trusted previous session in Phase 1: existing gate clears inferred changes.
    const normalized=priceIntegrity({...data,source:fixture?'LOCAL FIXTURE — NOT OFFICIAL':data.source},{market:'上市',tradeDate:date});
    return [normalized];
  });
  if(valid.length) assertSnapshotIntegrity(`official-price-day:TWSE:${date}`,{rows:valid},date,null);
  return {rows:valid,excluded,exclusions,filtered:raw.length-rows.length};
}
export async function fetchOfficialDay(date:string) {
  checkDate(date);
  const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),LIMITS.timeoutMs);
  try {
    let url=twseUrl(date), response=await fetch(url,{redirect:'manual',signal:controller.signal,headers:{accept:'application/json'}});
    if([301,302,307,308].includes(response.status)) {
      const next=new URL(response.headers.get('location')||'',url);
      if(next.origin!=='https://www.twse.com.tw'||next.pathname!==new URL(url).pathname) throw Error('OFFICIAL_REDIRECT_REJECTED');
      await response.body?.cancel(); url=next.toString();
      response=await fetch(url,{redirect:'manual',signal:controller.signal,headers:{accept:'application/json'}});
    }
    if(!response.ok) throw Error(`OFFICIAL_HTTP_${response.status}`);
    if(!/application\/json/i.test(response.headers.get('content-type')||'')) throw Error('OFFICIAL_CONTENT_TYPE_INVALID');
    const text=await boundedText(response.body), payload=JSON.parse(text);
    return {table:extractDay(payload,date),httpStatus:response.status,source:twseUrl(date)};
  } finally {clearTimeout(timer);}
}
