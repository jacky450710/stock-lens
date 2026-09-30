import {parseTpex,parseTwseT86,type NormalizedInstitutional} from './institutional';
import {latestValidTradingDay,taipeiTradingCandidates} from './latest-trading-day';
import {marketSourceProxy} from './market-source-proxy';
import {readSnapshot,writeSnapshot} from './server-snapshot';

type Market='TWSE'|'TPEx';
type Latest={date:string;rows:NormalizedInstitutional[];source:string;checkedAt:string;raw?:unknown};
const pending=new Map<Market,Promise<Latest|null>>();
const memory=new Map<Market,{at:number,data:Latest}>();
const maxAge=5*60_000;
const key=(market:Market)=>`institutional-latest-daily:${market}`;

async function json(url:string){
 const response=await fetch(url,{cache:'no-store',headers:{Accept:'application/json','User-Agent':'Mozilla/5.0 (compatible; StockLens/1.0)'},signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw Error(`官方法人來源回應 ${response.status}`);
 return response.json();
}
async function twse(date:string){
 let error:unknown;
 for(const host of ['www.twse.com.tw','wwwc.twse.com.tw'])try{
  const raw=await json(`https://${host}/rwd/zh/fund/T86?response=json&selectType=ALLBUT0999&date=${date}`);
  if(raw?.stat==='OK')return {raw,rows:parseTwseT86(raw)};
 }catch(e){error=e}
 try{const raw=await marketSourceProxy({kind:'t86',date});return {raw,rows:parseTwseT86(raw)}}catch(e){error=e}
 throw error||Error('TWSE T86 暫時無法取得');
}
async function fetchLatest(market:Market):Promise<Latest>{
 if(market==='TWSE'){
  const latest=await latestValidTradingDay(twse,(result,date)=>result.rows.length>100&&result.rows.every(row=>row.date===date),5);
  return {date:latest.date,rows:latest.data.rows,raw:latest.data.raw,source:'TWSE T86',checkedAt:latest.checkedAt};
 }
 const responses=await Promise.allSettled([json('https://www.tpex.org.tw/openapi/v1/tpex_3insti_daily_trading'),marketSourceProxy({kind:'tpex-institutional'})]);
 const parsed=responses.flatMap(result=>{if(result.status!=='fulfilled')return [];try{return parseTpex(result.value)}catch{return []}});
 // The existing proxy also supports TPEx's official date-specific report.
 // Try it only when the latest feed has not supplied today's complete cohort.
 const today=taipeiTradingCandidates(1)[0];
 if(!parsed.some(row=>row.date===today))try{
  parsed.push(...parseTpex(await marketSourceProxy({kind:'tpex-institutional',date:today})));
 }catch(e){console.warn('TPEx dated institutional source unavailable',e instanceof Error?e.message:String(e))}
 const date=parsed.map(row=>row.date).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)).sort().at(-1);
 if(!date||!taipeiTradingCandidates(5).includes(date))throw Error('TPEx 最新單日法人日期或欄位無效');
 const rows=parsed.filter(row=>row.date===date);
 if(rows.length<100)throw Error('TPEx 最新單日法人筆數不足');
 return {date,rows,source:'TPEx 三大法人 OpenAPI',checkedAt:new Date().toISOString()};
}

export async function latestInstitutionalDay(market:Market,force=false):Promise<Latest|null>{
 const hit=memory.get(market);
 if(!force&&hit&&Date.now()-hit.at<maxAge)return hit.data;
 if(pending.has(market))return pending.get(market)!;
 const task=(async()=>{
  const saved=await readSnapshot<Latest>(key(market));
  if(!force&&saved&&Date.now()-saved.updatedAt<maxAge){memory.set(market,{at:saved.updatedAt,data:saved.data});return saved.data}
  try{
   const current=await fetchLatest(market);
   if(saved?.data?.date&&saved.data.date>current.date)return saved.data;
   await writeSnapshot(key(market),current,current.date);
   memory.set(market,{at:Date.now(),data:current});
   return current;
  }catch(e){
   console.error('Latest institutional daily source unavailable',market,e instanceof Error?e.message:String(e));
   return saved&&Date.now()-saved.updatedAt<maxAge?saved.data:null;
  }
 })().finally(()=>pending.delete(market));
 pending.set(market,task);return task;
}
