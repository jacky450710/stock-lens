import {validatedAdjusted} from './timeframes';
import {canonicalDaily,type DailyRecord} from './canonical-daily';
import {readSnapshot,writeSnapshot} from './server-snapshot';
export const HISTORY_VERSION='history-v3';
const inFlight=new Map<string,Promise<any>>();
export async function historyView(id:string,force:boolean,fm:(dataset:string,id:string,start:string)=>Promise<any[]>){
 const snapshot=await readSnapshot<any>(`stock:${id}`),base=snapshot?.data;
 if(!base?.bars?.length)throw Error('請先完成個股分析，再載入歷史 K 線。');
 const latest=base.bars.at(-1).date,key=`${HISTORY_VERSION}:${id}:${latest}:${base.fetchedAt}`;
 if(!force){const saved=await readSnapshot<any>(key);if(saved&&Date.now()-saved.updatedAt<3600000)return {...saved.data,cacheStatus:'snapshot'};}
 const requestKey=key+(force?':force':'');if(inFlight.has(requestKey))return inFlight.get(requestKey);
 const request=(async()=>{
  const start=new Date(Date.now()-7*366*86400000).toISOString().slice(0,10);
  const result=await Promise.allSettled([fm('TaiwanStockPrice',id,start),fm('TaiwanStockPriceAdj',id,start)]);
  let raw:DailyRecord[]=base.bars,warnings:string[]=[];
  if(result[0].status==='fulfilled'){
   const rows=result[0].value;if(rows.some(r=>String(r.stock_id)!==id))throw Error('HISTORY_SYMBOL_MISMATCH');
   const old=rows.filter(r=>r.date<base.bars[0].date).map(r=>({date:r.date,open:r.open,high:r.max,low:r.min,close:r.close,volume:r.Trading_Volume,turnoverValue:r.Trading_money,source:'FinMind TaiwanStockPrice'}));
   raw=canonicalDaily([...old,...base.bars],id,base.market,base.source);
  }else warnings.push('延伸歷史未取得：'+String(result[0].reason?.message||result[0].reason));
  let adjusted:null|ReturnType<typeof validatedAdjusted>=null,adjustmentError='';
  try{if(result[1].status!=='fulfilled')throw result[1].reason;adjusted=validatedAdjusted(raw,result[1].value,id)}catch(e){adjustmentError=e instanceof Error?e.message:String(e)}
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(adjusted?.map(b=>[b.date,b.adjustmentFactor])||[])));
  const adjustmentVersion=HISTORY_VERSION+'-'+Array.from(new Uint8Array(hash)).map(n=>n.toString(16).padStart(2,'0')).join('');
  const data={symbol:id,latestDataDate:latest,raw,adjusted,adjustmentVersion,adjustmentSource:'FinMind TaiwanStockPriceAdj',adjustmentStatus:adjusted?'VALIDATED':'INSUFFICIENT',adjustmentError,warnings,checkedAt:new Date().toISOString()};
  await writeSnapshot(key,data,latest);return data;
 })().finally(()=>inFlight.delete(requestKey));inFlight.set(requestKey,request);return request;
}
