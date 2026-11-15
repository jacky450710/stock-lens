import {priceIntegrity,validDate,latestCompletedDate} from './data-integrity';
const ORIGIN='https://api.fugle.tw/marketdata/v1.0/stock';
export async function fugleOtcRequest(key:string,symbol?:string,request:typeof fetch=fetch){
 if(!key||symbol&&!['6173','6274','3105','3131'].includes(symbol))throw Error('FUGLE_OTC_REQUEST_REJECTED');
 const path=symbol?'/intraday/quote/'+symbol:'/snapshot/quotes/OTC?type=COMMONSTOCK';
 let response:Response;try{response=await request(ORIGIN+path,{headers:{'X-API-KEY':key,Accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(3500)});}catch{throw Error('FUGLE_OTC_NETWORK_OR_TIMEOUT');}
 if(!response.ok){await response.body?.cancel();return {httpStatus:response.status,errorCode:response.status===401?'FUGLE_OTC_AUTH_REQUIRED':response.status===403?'FUGLE_OTC_ENTITLEMENT_DENIED':response.status===429?'FUGLE_OTC_RATE_LIMITED':'FUGLE_OTC_HTTP_ERROR',data:null};}
 if(!/application\/json/i.test(response.headers.get('content-type')||'')){await response.body?.cancel();throw Error('FUGLE_OTC_CONTENT_TYPE_INVALID');}
 const reader=response.body!.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let text='',bytes=0;
 try{for(;;){const r=await reader.read();if(r.done)break;bytes+=r.value.byteLength;if(bytes>1500000)throw Error('FUGLE_OTC_BYTE_LIMIT');text+=decoder.decode(r.value,{stream:true});}text+=decoder.decode();}finally{await reader.cancel().catch(()=>{});}
 let data:any;try{data=JSON.parse(text);}catch{throw Error('FUGLE_OTC_JSON_INVALID');}
 return {httpStatus:200,errorCode:null,data};
}
/** Snapshot has no independently dated previous close. Never derive it from change.
 * Display and volume contracts must be confirmed separately by the server caller. */
export function normalizeFugleOtcSnapshot(payload:any,catalog:Map<string,any>){
 if(payload?.market!=='OTC'||!validDate(payload?.date)||payload.date>latestCompletedDate()||!Array.isArray(payload.data)||!payload.data.length||payload.data.length>3000)throw Error('FUGLE_OTC_IDENTITY_INVALID');
 const seen=new Set<string>(),rows:any[]=[],excluded:Record<string,number>={};
 for(const r of payload.data){
  const stock=catalog.get(r.symbol);if(r.type!=='EQUITY'||stock?.market!=='上櫃'||!/^\d{4}$/.test(r.symbol)){excluded.OUTSIDE_CONTROLLED_OTC_SCOPE=(excluded.OUTSIDE_CONTROLLED_OTC_SCOPE||0)+1;continue;}
  if(seen.has(r.symbol))throw Error('FUGLE_OTC_DUPLICATE_SYMBOL');seen.add(r.symbol);
  const stamp=Number(r.lastUpdated)/1000,local=new Date(stamp+8*3600000);if(!Number.isFinite(stamp)||!Number.isSafeInteger(Number(r.lastUpdated))||local.toISOString().slice(0,10)!==payload.date)throw Error('FUGLE_OTC_TIMESTAMP_INVALID');
  const volume=r.tradeVolume*1000;if(!Number.isSafeInteger(volume)||volume<0||typeof r.tradeValue!=='number'||!Number.isFinite(r.tradeValue)||r.tradeValue<0)throw Error('FUGLE_OTC_UNITS_INVALID');
  if(![r.openPrice,r.highPrice,r.lowPrice,r.closePrice].every(v=>typeof v==='number'&&Number.isFinite(v)&&v>0)){excluded.NO_COMPLETE_OHLC=(excluded.NO_COMPLETE_OHLC||0)+1;continue;}
  const row=priceIntegrity({symbol:r.symbol,name:r.name,market:'上櫃',tradeDate:payload.date,open:r.openPrice,high:r.highPrice,low:r.lowPrice,close:r.closePrice,volume,turnoverValue:r.tradeValue,previousClose:null,previousTradeDate:null,source:'Fugle OTC Snapshot',provider:'fugle',providerTimestamp:new Date(stamp).toISOString()},{symbol:r.symbol,market:'上櫃',tradeDate:payload.date});
  if(volume>0&&(r.tradeValue<row.low*volume*.99||r.tradeValue>row.high*volume*1.01))throw Error('FUGLE_OTC_TURNOVER_UNIT_CONFLICT');rows.push(row);
 }
 if(!rows.length)throw Error('FUGLE_OTC_NO_VERIFIED_ROWS');return {date:payload.date,rows,sourceRecordCount:payload.data.length,excluded};
}
export function fugleOtcDisplayAllowed(vars:Record<string,unknown>){return vars.FUGLE_OTC_DISPLAY_AUTHORIZED==='1'&&vars.FUGLE_OTC_VOLUME_CONTRACT==='lots-regular-v1';}
export function fugleOtcProbeSummary(result:any,symbol?:string){const p=result.data;return {endpoint:symbol?'intraday/quote':'snapshot/quotes/OTC',symbol:symbol||null,httpStatus:result.httpStatus,errorCode:result.errorCode,date:p&&validDate(p.date)?p.date:null,market:p?.market==='OTC'?'OTC':null,recordCount:Array.isArray(p?.data)?p.data.length:p?1:0,fields:p?Object.keys(symbol?p:p.data?.[0]||{}).filter(k=>/^[A-Za-z][A-Za-z0-9]{0,32}$/.test(k)).slice(0,40):[],displayAuthorized:false,persisted:false};}
