import {parseTwseMiIndex} from '../../lib/market-daily';
import {assertSnapshotIntegrity, latestCompletedDate, priceIntegrity, validDate} from '../../lib/data-integrity';
import {normalizeTradeDate} from '../../lib/canonical-market';
import {boundedText, HttpError, LIMITS} from './format';
import {excludedSymbolEvidence} from './security-scope';

export const twseUrl=(date:string)=>`https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${date.replaceAll('-','')}&type=ALLBUT0999&response=json`;
export function checkDate(date:string) {
  if(!validDate(date)||date>latestCompletedDate()) throw new HttpError(400,'TRADE_DATE_INVALID');
}
export function extractDay(payload:any,date:string,fixture=false) {
  checkDate(date);
  if(typeof payload?.stat==='string'&&/很抱歉|沒有符合條件|查無資料|尚無資料/.test(payload.stat)&&(!payload.tables?.some((t:any)=>t.data?.length)))throw Error('OFFICIAL_NOT_YET_PUBLISHED');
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
    // Missing OHLC is not necessarily non-traded (odd-lot turnover can exist).
    if([row.open,row.high,row.low,row.close].every(v=>v===null)&&row.volume!==null&&row.volume>=0&&row.turnoverValue!==null&&row.turnoverValue>=0) {
      excluded++; exclusions.push({symbol:row.symbol,reason:'OFFICIAL_OHLC_UNAVAILABLE'}); return [];
    }
    if(row.turnoverValue===null||!Number.isFinite(row.turnoverValue)||row.turnoverValue<0||!Number.isSafeInteger(row.volume)) throw Error('TURNOVER_OR_VOLUME_INVALID');
    const {raw:_raw,...data}=row;
    // No dated trusted previous session in Phase 1: existing gate clears inferred changes.
    const normalized=priceIntegrity({...data,source:fixture?'LOCAL FIXTURE — NOT OFFICIAL':data.source},{market:'上市',tradeDate:date});
    return [{...normalized,officialReference:{signedChange:data.change,undatedPreviousClose:data.previousClose,verifiedDate:null}}];
  });
  if(valid.length) assertSnapshotIntegrity(`official-price-day:TWSE:${date}`,{rows:valid},date,null);
  const filteredSecurities=excludedSymbolEvidence(fields,raw);
  if(filteredSecurities.length!==raw.length-rows.length) throw Error('SYMBOL_SCOPE_ACCOUNTING_INVALID');
  return {rows:valid,excluded,exclusions,filtered:raw.length-rows.length,filteredSecurities};
}
// Injection is only a unit-test seam; HTTP input cannot select a URL, timeout or fetcher.
export async function fetchOfficialDay(date:string,options:{fetch?:typeof fetch;timeoutMs?:number}={}) {
  checkDate(date);
  const request=options.fetch||fetch;
  const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),options.timeoutMs??LIMITS.timeoutMs);
  let response:Response|undefined;
  try {
    let url=twseUrl(date),requests=1;
    response=await request(url,{redirect:'manual',signal:controller.signal,headers:{accept:'application/json'}});
    // Two documented official paths, one shared deadline and at most two HTTP calls.
    // A 429/403, redirect to an error page or invalid payload never triggers fallback.
    if(response.status>=500&&response.status<=599){
      await response.body?.cancel();url=twseUrl(date).replace('/rwd/zh/afterTrading/MI_INDEX','/exchangeReport/MI_INDEX');requests++;
      response=await request(url,{redirect:'manual',signal:controller.signal,headers:{accept:'application/json'}});
    }
    if([301,302,303,307,308].includes(response.status)) {
      if(requests>=2)throw Error('OFFICIAL_REDIRECT_LIMIT');
      requests++;const location=response.headers.get('location');
      let next:URL;
      try { if(!location) throw Error(); next=new URL(location,url); }
      catch { throw Error('OFFICIAL_REDIRECT_REJECTED'); }
      if(next.origin!=='https://www.twse.com.tw'||next.pathname!==new URL(url).pathname||next.username||next.password) throw Error('OFFICIAL_REDIRECT_REJECTED');
      await response.body?.cancel(); url=next.toString();
      response=await request(url,{redirect:'manual',signal:controller.signal,headers:{accept:'application/json'}});
      if([301,302,303,307,308].includes(response.status)) throw Error('OFFICIAL_REDIRECT_LIMIT');
    }
    if(!response.ok) throw Error(`OFFICIAL_HTTP_${response.status}`);
    if(!/application\/json/i.test(response.headers.get('content-type')||'')) throw Error('OFFICIAL_CONTENT_TYPE_INVALID');
    const text=await boundedText(response.body);
    let payload:any;
    try {payload=JSON.parse(text);} catch {throw Error('OFFICIAL_JSON_INVALID');}
    return {table:extractDay(payload,date),httpStatus:response.status,source:url};
  } catch(error) {
    if(controller.signal.aborted) throw Error('OFFICIAL_TIMEOUT');
    if(error instanceof TypeError) throw Error('OFFICIAL_NETWORK_ERROR');
    throw error;
  } finally {
    clearTimeout(timer);
    await response?.body?.cancel().catch(()=>{});
  }
}
