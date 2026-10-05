import {adjustmentFailure,requestMarketJSON,UpstreamRequestError} from './upstream-data';
import {officialStockActions} from './official-stock-actions';
import {validDailyBar} from './canonical-daily';
import {validHistoryTail} from './history-rows';
import {validatedAdjusted,adjustmentActions,adjustDailyBars,yahooAdjustmentRows} from './timeframes';
import {canonicalDaily,type DailyRecord} from './canonical-daily';
import {readSnapshot,writeSnapshot} from './server-snapshot';
export const HISTORY_VERSION='history-v5-technical';
const inFlight=new Map<string,Promise<any>>();
const errorReason=(e:unknown)=>e instanceof UpstreamRequestError?`UPSTREAM_HTTP_${e.httpStatus??'NETWORK'}`:e instanceof Error?e.message:'REQUEST_FAILED';
export async function historyView(id:string,force:boolean,fm:(dataset:string,id:string,start:string)=>Promise<any[]>){
 const snapshot=await readSnapshot<any>(`stock:${id}`),base=snapshot?.data;
 if(!base?.bars?.length)throw Error('請先完成個股分析，再載入歷史 K 線。');
 const latest=base.bars.at(-1).date,key=`${HISTORY_VERSION}:${id}:${latest}:${base.fetchedAt}`;
 if(!force){
  const saved=await readSnapshot<any>(key),data=saved?.data,age=saved?Date.now()-saved.updatedAt:Infinity;
  const fresh=data?.symbol===id&&data.latestDataDate===latest&&data.sourceRevision?.startsWith(HISTORY_VERSION)&&age>=0&&age<(data.adjustmentStatus==='VALIDATED'?300_000:15_000);
  const validRaw=fresh&&data.raw?.length&&data.raw.every(validDailyBar)&&data.raw.at(-1).date===latest&&['open','high','low','close'].every(k=>data.raw.at(-1)[k]===base.bars.at(-1)[k]);
  const validAdjusted=validRaw&&(data.adjustmentStatus!=='VALIDATED'||data.adjusted?.length===data.raw.length&&data.adjusted.every((b:any,i:number)=>validDailyBar(b)&&b.date===data.raw[i].date)&&['open','high','low','close'].every(k=>data.adjusted.at(-1)[k]===data.raw.at(-1)[k]));
  if(validAdjusted)return {...data,cacheStatus:'snapshot'};
 }
 const requestKey=key;if(inFlight.has(requestKey))return inFlight.get(requestKey);
 const request=(async()=>{
  const start=new Date(Date.now()-11*366*86400000).toISOString().slice(0,10);
  const result=await Promise.allSettled([fm('TaiwanStockPrice',id,start),fm('TaiwanStockPriceAdj',id,start)]);
  let raw:DailyRecord[]=base.bars,warnings:string[]=[],errors:string[]=[],nativeRows:any[]|undefined;
  try{
   if(result[0].status!=='fulfilled')throw result[0].reason;
   const rows=result[0].value;if(!rows.length)throw Error('EMPTY_RAW_UPSTREAM');
   if(rows.some(r=>String(r.stock_id)!==id))throw Error('HISTORY_SYMBOL_MISMATCH');
   if(new Set(rows.map(r=>r.date)).size!==rows.length)throw Error('HISTORY_DUPLICATE_DATE');
   const mapped=rows.filter(r=>r.date<=latest).map(r=>({date:r.date,open:r.open,high:r.max,low:r.min,close:r.close,volume:r.Trading_Volume,turnoverValue:r.Trading_money,source:'FinMind TaiwanStockPrice'}));
   const checked=validHistoryTail(mapped);if(checked.invalidDates.length)warnings.push('部分較早歷史未通過價格驗證，僅顯示後續連續有效資料。');
   if(!checked.bars.length)throw Error('EMPTY_VALID_RAW_UPSTREAM');
   const last=checked.bars.at(-1)!.date;
   raw=canonicalDaily([...checked.bars.filter(b=>b.date<latest),...base.bars.filter((b:DailyRecord)=>b.date>last||b.date===latest)],id,base.market,base.source);
   nativeRows=rows;
  }catch(error){errors.push('FinMind raw: '+errorReason(error));warnings.push('延伸歷史暫時無法取得，保留最近有效一般 K。');}
  if(!raw.length||!raw.every(validDailyBar))throw Error('INVALID_TECHNICAL_RAW_SERIES');
  const nativeBasis=base.rawPriceBasis==='native'||raw.every(b=>/FinMind TaiwanStockPrice|TWSE STOCK_DAY|TWSE.*指定交易日/.test(b.source||''));
  let adjusted:null|ReturnType<typeof validatedAdjusted>=null,adjustmentStatus='VALIDATED',adjustmentSource='FinMind TaiwanStockPriceAdj';
  let actions:ReturnType<typeof adjustmentActions>=[];
  try{if(result[1].status!=='fulfilled')throw result[1].reason;if(!result[1].value.length)throw Error('EMPTY_ADJUSTED_UPSTREAM');adjusted=validatedAdjusted(raw,result[1].value,id,nativeRows)}catch(e){
   adjustmentStatus=adjustmentFailure(e);errors.push('FinMind adjusted: '+errorReason(e));
   if(nativeBasis)try{
    actions=await officialStockActions(id,base.market,raw[0].date,latest,force);
    const daily=adjustDailyBars(raw,actions);
    adjusted=daily.map(b=>({...b,adjustedOHLC:{open:b.open,high:b.high,low:b.low,close:b.close},source:'TWSE official corporate action reference prices',previousClose:null,change:null,changePercent:null}));
    adjustmentSource='TWSE official corporate action reference prices';adjustmentStatus='VALIDATED';
   }catch(error){actions=[];errors.push('TWSE actions: '+errorReason(error));}
   // Require all event families, not a dividend-only series masquerading as
   // complete restoration. Empty successful datasets are valid; failed ones aren't.
   if(!adjusted)try{
    if(!nativeBasis)throw Error('NATIVE_PRICE_BASIS_UNVERIFIED');
    const datasets=['TaiwanStockDividendResult','TaiwanStockCapitalReductionReferencePrice','TaiwanStockSplitPrice','TaiwanStockParValueChange'];
    const events=await Promise.all(datasets.map(dataset=>fm(dataset,['TaiwanStockSplitPrice','TaiwanStockParValueChange'].includes(dataset)?'':id,raw[0].date)));
    actions=events.flatMap((rows,i)=>{
     if(rows.some(r=>!r.stock_id||!/^\d{4}-\d{2}-\d{2}$/.test(r.date)))throw Error('INVALID_ACTION_SCHEMA');
     const selected=rows.filter(r=>String(r.stock_id)===id&&r.date>raw[0].date&&r.date<=latest);
     const parsed=adjustmentActions(selected,'FinMind '+datasets[i]+' reference price');
     if(parsed.length!==selected.length)throw Error('INVALID_ACTION_REFERENCE');return parsed;
    });
    const daily=adjustDailyBars(raw,actions);
    adjusted=daily.map(b=>({...b,adjustedOHLC:{open:b.open,high:b.high,low:b.low,close:b.close},source:'FinMind corporate action reference prices',previousClose:null,change:null,changePercent:null}));
    adjustmentSource='FinMind corporate action reference prices';adjustmentStatus='VALIDATED';
   }catch(actionError){actions=[];errors.push('FinMind actions: '+errorReason(actionError));warnings.push('公司行動參考資料未完整驗證；僅接受通過驗證的還原日線。');}
   // Existing Yahoo daily source supplies adjusted close; never ask for adjusted weekly/monthly.
   if(!adjusted)try{
    const suffix=base.market==='上櫃'?'TWO':'TW',url=new URL(`https://query1.finance.yahoo.com/v8/finance/chart/${id}.${suffix}`);
    url.search=new URLSearchParams({period1:String(Math.floor(new Date(raw[0].date+'T00:00:00Z').getTime()/1000)),period2:String(Math.floor(Date.now()/1000)),interval:'1d',events:'div,splits'}).toString();
    const j=await requestMarketJSON(url,{symbol:id,market:base.market}),r=j?.chart?.result?.[0],q=r?.indicators?.quote?.[0],adj=r?.indicators?.adjclose?.[0]?.adjclose;
    if(r?.meta?.symbol!==`${id}.${suffix}`||!adj||!q)throw Error('YAHOO_ADJUSTMENT_UNAVAILABLE');
    const {rows,providerRaw,quotes}=yahooAdjustmentRows(r,id);
    // Yahoo historical quote OHLC is split-adjusted already. Recover the raw
    // basis only from explicit split events; never infer a split from a gap.
    const byDate=new Map(providerRaw.map(b=>[b.date,b])),quoteByDate=new Map(quotes.map(b=>[b.date,b]));
    const yahooRaw=raw.map(b=>{
     const p=byDate.get(b.date),quote=quoteByDate.get(b.date);
     if(b.date!==latest&&(b.source?.includes('Yahoo')||result[0].status!=='fulfilled')&&p&&quote&&['open','high','low','close'].every(k=>Math.abs((b as any)[k]-(quote as any)[k])<=.03+Math.abs((b as any)[k])*.0001))return {...b,open:p.open,high:p.max,low:p.min,close:p.close,source:'Yahoo Finance unadjusted daily OHLC (explicit split reversal)'};
     return b;
    });
    const verified=validatedAdjusted(yahooRaw,rows,id,providerRaw).map(b=>({...b,source:'Yahoo Finance adjusted daily OHLC'}));
    raw=yahooRaw;adjusted=verified;adjustmentSource='Yahoo Finance adjusted daily OHLC';adjustmentStatus='VALIDATED';
   }catch(fallback){errors.push('Yahoo adjusted: '+errorReason(fallback));if(fallback instanceof UpstreamRequestError)adjustmentStatus='REQUEST_FAILED';console.error('adjustment_fallback',{symbol:id,market:base.market,status:adjustmentStatus,reason:fallback instanceof Error?fallback.message:'validation failed',timestamp:new Date().toISOString()})}
  }
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify({raw:raw.map(b=>[b.date,b.open,b.high,b.low,b.close,b.volume]),adjusted:adjusted?.map(b=>[b.date,b.open,b.high,b.low,b.close,b.adjustmentFactor]),actions:actions.map(a=>[a.date,a.factor,a.source])})));
  const adjustmentVersion=HISTORY_VERSION+'-'+Array.from(new Uint8Array(hash)).map(n=>n.toString(16).padStart(2,'0')).join('');
  const sourceRevision=adjustmentVersion;
  const data={sourceRevision,errorReason:adjusted?null:errors.join('; '),sourceDiagnostics:errors,rawPriceBasis:nativeBasis?'native':'source-defined',symbol:id,latestDataDate:latest,raw,adjusted,adjustmentVersion,adjustmentSource,adjustmentStatus,adjustmentBasis:'latest-trading-day',adjustmentActions:actions,warnings,checkedAt:new Date().toISOString()};
  await writeSnapshot(key,data,latest);return data;
 })().finally(()=>inFlight.delete(requestKey));inFlight.set(requestKey,request);return request;
}
