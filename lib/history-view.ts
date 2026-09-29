import {validHistoryTail} from './history-rows';
import {canonicalDaily,type DailyRecord} from './canonical-daily';
import {readSnapshot,writeSnapshot} from './server-snapshot';
import {restoreKCanonical} from './restore-k-canonical';
import {adjustmentActions} from './timeframes';
import {normalizeCorporateActions} from './corporate-action-normalization';
export const HISTORY_VERSION='history-v4-restore-canonical';
const inFlight=new Map<string,Promise<any>>();
export async function historyView(id:string,force:boolean,fm:(dataset:string,id:string,start:string)=>Promise<any[]>){
 const snapshot=await readSnapshot<any>(`stock:${id}`),base=snapshot?.data;
 if(!base?.bars?.length)throw Error('請先完成個股分析，再載入歷史 K 線。');
 const latest=base.bars.at(-1).date,key=`${HISTORY_VERSION}:${id}:${latest}:${base.fetchedAt}`;
 if(!force){const saved=await readSnapshot<any>(key);if(saved&&Date.now()-saved.updatedAt<3600000)return {...saved.data,cacheStatus:'snapshot'};}
 const requestKey=key+(force?':force':'');if(inFlight.has(requestKey))return inFlight.get(requestKey);
 const request=(async()=>{
  const start=new Date(Date.now()-11*366*86400000).toISOString().slice(0,10);
  const result=await Promise.allSettled([fm('TaiwanStockPrice',id,start),fm('TaiwanStockDividendResult',id,start)]);
  let raw:DailyRecord[]=base.bars,warnings:string[]=[];
  if(result[0].status==='fulfilled'){
   const rows=result[0].value;if(rows.some(r=>String(r.stock_id)!==id))throw Error('HISTORY_SYMBOL_MISMATCH');
   const old=rows.filter(r=>r.date<base.bars[0].date).map(r=>({date:r.date,open:r.open,high:r.max,low:r.min,close:r.close,volume:r.Trading_Volume,turnoverValue:r.Trading_money,source:'FinMind TaiwanStockPrice'}));
   const checked=validHistoryTail(old);if(checked.invalidDates.length){warnings.push('部分較早歷史未通過價格驗證，僅顯示後續連續有效資料。');console.error('historical_ohlcv_validation',{symbol:id,market:base.market,invalidDates:checked.invalidDates,timestamp:new Date().toISOString()})}raw=canonicalDaily([...checked.bars,...base.bars],id,base.market,base.source);
  }else warnings.push('延伸歷史暫時無法取得，保留最近有效資料。');
  // The existing secondary snapshot retains previously fetched corporate actions.
  const secondary=await readSnapshot<any>(`stock-secondary:${id}`);
  const freshSecondary=secondary&&Date.now()-secondary.updatedAt<6*3600000;
  const currentActions=result[1].status==='fulfilled'?adjustmentActions(result[1].value):[];
  const useSecondary=freshSecondary&&(!currentActions.length);
  const sourceActions=useSecondary?secondary.data?.adjustmentActions||[]:currentActions;
  const normalized=normalizeCorporateActions(id,raw,sourceActions);
  // The secondary reader requests 450 days. Leave a one-day safety margin at
  // its lower boundary; never project a short action list across eleven years.
  const coverageStart=!useSecondary&&result[1].status==='fulfilled'?start:useSecondary
   ?new Date(secondary.updatedAt-449*86400000).toISOString().slice(0,10)
   :normalized.actions.length?start:null;
  const restored=restoreKCanonical(coverageStart?raw.filter(b=>b.date>=coverageStart):[],normalized.actions,id);
  const adjusted=restored.records,adjustmentStatus=restored.status;
  const adjustmentSource='Verified corporate action reference prices (partial history)';
  if(result[1].status==='rejected')warnings.push('公司行動更新暫時無法取得，僅使用已有且可驗證的參考價。');
  if(adjusted)warnings.push('僅依已取得的公司行動調整；完整歷史事件尚未驗證。');
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(adjusted?.map(b=>[b.date,b.adjustmentFactor])||[])));
  const adjustmentVersion=HISTORY_VERSION+'-'+Array.from(new Uint8Array(hash)).map(n=>n.toString(16).padStart(2,'0')).join('');
  const data={symbol:id,latestDataDate:latest,raw,adjusted,adjustmentVersion,adjustmentSource,adjustmentStatus,adjustmentCoverageStart:coverageStart,unsupportedActions:[...restored.unsupported,...normalized.unsupported],appliedActions:restored.actions.length,warnings,checkedAt:new Date().toISOString()};
  await writeSnapshot(key,data,latest);return data;
 })().finally(()=>inFlight.delete(requestKey));inFlight.set(requestKey,request);return request;
}
