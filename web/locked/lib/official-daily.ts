import {publishedTpexCsv,publishedTpexPrices} from './tpex-official-published';
import {fetchOfficialJson} from './official-fetch';
import {disclosureDate} from './fundamental-normalization';
import {parseTwseMiIndex,parseTpexDaily,type ParsedDailyMarket} from './market-daily';
import {priceIntegrity,validDate,latestCompletedDate} from './data-integrity';
import {readSnapshot,writeSnapshot} from './server-snapshot';
import {boundedText} from './premium-batch-writer';
const pending=new Map<string,Promise<ParsedDailyMarket[]>>();
/** Explicit unpriced exclusions are different from silently dropped malformed OHLCV. */
export function validatedOfficialPriceRows(parsed:ParsedDailyMarket[],market:string,date:string){
 const seen=new Set<string>(),rows:ParsedDailyMarket[]=[];
 for(const p of parsed){
  if(p.market!==market||p.tradeDate!==date||seen.has(p.symbol))throw Error('OFFICIAL_PRICE_IDENTITY_INVALID');seen.add(p.symbol);
  if(!Number.isSafeInteger(p.volume)||p.volume!<0||!Number.isFinite(p.turnoverValue)||p.turnoverValue!<0)throw Error('OFFICIAL_PRICE_UNITS_INVALID');
  if([p.open,p.high,p.low,p.close].every(v=>v===null))continue;
  try{rows.push(priceIntegrity({...p,previousClose:null,previousTradeDate:null,change:null,changePercent:null},{market,tradeDate:date}));}
  catch{throw Error('OFFICIAL_PRICE_OHLCV_INVALID');}
 }
 if(!rows.length)throw Error('OFFICIAL_PRICE_NO_VALID_DATA');return rows;
}

export function parseTpexPriceTable(payload:any,date:string){
  if(disclosureDate(payload?.date)!==date)throw Error('TPEX_PRICE_DATE_MISMATCH');
  const table=payload.tables?.find((t:any)=>t.fields?.some((f:string)=>f==='收盤'||f==='收盤價'));
  if(!table||!Array.isArray(table.data)||table.data.length>3000||table.totalCount!==undefined&&Number(table.totalCount)!==table.data.length)throw Error('TPEX_PRICE_SCHEMA_UNVERIFIED');
  const at=(names:string[])=>table.fields.findIndex((f:string)=>names.includes(f.trim()));
  const cols={Code:at(['代號','股票代號','證券代號']),Name:at(['名稱','股票名稱','證券名稱']),Close:at(['收盤','收盤價']),Open:at(['開盤','開盤價']),High:at(['最高','最高價']),Low:at(['最低','最低價']),TradingShares:at(['成交股數']),TransactionAmount:at(['成交金額','成交金額(元)','成交金額（元）']),Change:at(['漲跌','漲跌價差'])};
  if(['Code','Close','Open','High','Low','TradingShares'].some(k=>cols[k as keyof typeof cols]<0))throw Error('TPEX_PRICE_FIELDS_UNVERIFIED');
  return parseTpexDaily(table.data.map((r:any[])=>({...Object.fromEntries(Object.entries(cols).map(([k,i])=>[k,i<0?null:r[i]])),Date:date})));
}
export async function officialDay(market:string,date:string,options:{persist?:boolean;forceOfficial?:boolean}={}):Promise<ParsedDailyMarket[]>{
  if(!validDate(date))throw Error('PRICE_DATE_INVALID');
  const otc=market==='上櫃',key=`official-price-day:${otc?'TPEx':'TWSE'}:${date}`;
  const requestKey=key+(options.persist===false?':spool':'')+(options.forceOfficial?':official-check':'');
  if(pending.has(requestKey))return pending.get(requestKey)!;
  const task=(async()=>{
    const hit=await readSnapshot<any>(key);if(!options.forceOfficial&&hit?.data?.rows?.length&&(date<latestCompletedDate()||Date.now()-hit.updatedAt<3600000))return hit.data.rows;
    const url=otc?`https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${date.replaceAll('-','/')}&response=json`:`https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${date.replaceAll('-','')}&type=ALLBUT0999&response=json`;
    let r:Response;
    try{r=await fetchOfficialJson(url,{headers:{Accept:'application/json','User-Agent':'StockLensV2/2.0'},redirect:'manual',signal:AbortSignal.timeout(10000)});}
    catch(e){
      // Only the confirmed official error-page redirect qualifies. No retry on
      // auth, rate limits, network errors or timeouts. Latest CSV must match date.
      if(!otc||!(e instanceof Error)||e.message!=='OFFICIAL_REDIRECT_ERROR_PAGE')throw e;
      const rows=validatedOfficialPriceRows(publishedTpexPrices(await publishedTpexCsv('price'),date),'上櫃',date);
      if(options.persist!==false)await writeSnapshot(key,{market:'上櫃',rows,source:'TPEx 官方公開 CSV',tradeDate:date},date);
      return rows as ParsedDailyMarket[];
    }
    if(!r.ok)throw Error('OFFICIAL_PRICE_HTTP_'+r.status);
    const payload:any=JSON.parse(await boundedText(r,2_000_000));if(!otc&&/沒有符合條件的資料/.test(String(payload?.stat))&&(!payload.data||payload.data.length===0)&&(!payload.tables||payload.tables.every((t:any)=>!t.data?.length)))throw Error('OFFICIAL_CONFIRMED_NO_SESSION');if(otc&&payload?.stat==='ok'&&disclosureDate(payload?.date)===date&&Array.isArray(payload.tables)&&payload.tables.every((t:any)=>Array.isArray(t.data)&&!t.data.length))throw Error('OFFICIAL_CONFIRMED_NO_SESSION');if(!otc&&(payload.stat!=='OK'||String(payload.date)!==date.replaceAll('-','')))throw Error('OFFICIAL_PRICE_PUBLICATION_DATE_MISMATCH');const parsed=otc?parseTpexPriceTable(payload,date):parseTwseMiIndex(payload,date);
    const rows=validatedOfficialPriceRows(parsed,market,date);
    if(!rows.length)throw Error('OFFICIAL_PRICE_NO_VALID_DATA');
    if(options.persist!==false)await writeSnapshot(key,{market:otc?'上櫃':'上市',rows,source:otc?'TPEx':'TWSE',tradeDate:date},date);
    return rows as ParsedDailyMarket[];
  })().finally(()=>pending.delete(requestKey));pending.set(requestKey,task);return task;
}
/** Match each symbol to its last available official trading session, never a calendar-day guess. */
export async function completeOfficialPrices(rows:ParsedDailyMarket[],market:string,fetchDay=(date:string)=>officialDay(market,date)){
  if(!rows.length)return rows;
  const dates=new Set(rows.map(r=>r.tradeDate));if(dates.size!==1)throw Error('OFFICIAL_PRICE_MIXED_DATES');
  const date=rows[0].tradeDate,previous=new Map<string,ParsedDailyMarket>();
  const needed=new Set(rows.filter(r=>r.close!==null).map(r=>r.symbol));
  for(let back=1;back<=12&&needed.size;back++){
    const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-back);if([0,6].includes(d.getUTCDay()))continue;
    const requested=d.toISOString().slice(0,10);
    try{for(const r of await fetchDay(requested)){if(needed.has(r.symbol)&&r.close!==null&&r.close>0&&r.tradeDate===requested){previous.set(r.symbol,r);needed.delete(r.symbol)}}}catch(e){if(/HTTP|SCHEMA|FIELDS|DATE_MISMATCH|DATE_UNAVAILABLE|TPEX_CSV|TPEX_PUBLISHED/.test(String(e)))break}
  }
  return rows.flatMap(r=>{try{const p=previous.get(r.symbol);return [priceIntegrity({...r,market,previousClose:p?.close??null,previousTradeDate:p?.tradeDate??null,previousSource:p?.source??null,previousOfficialRecord:p?Object.fromEntries(['symbol','market','tradeDate','date','open','high','low','close','volume','turnoverValue','previousClose','previousTradeDate','change','changePct','changePercent','source'].map(k=>[k,(p as any)[k]])):null,integrityIssues:r.previousClose!==null&&p&&Math.abs(r.previousClose-p.close!)>1e-6?['OFFICIAL_REFERENCE_DIFFERS_FROM_PREVIOUS_CLOSE']:[]},{tradeDate:date})]}catch{return []}}) as ParsedDailyMarket[];
}
