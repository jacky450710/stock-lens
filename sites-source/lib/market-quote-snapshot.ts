import {financialRevision} from './market-financial-revision';
import {readSnapshot,writeSnapshot} from './server-snapshot';
import {taipeiTradingCandidates} from './latest-trading-day';
type Market='twse'|'tpex';
export function completeOfficialQuotes(rows:any[],date:string){
 return Array.isArray(rows)&&rows.length>100&&rows.every(r=>r.tradeDate===date)
  &&new Set(rows.map(r=>r.symbol)).size===rows.length
  &&rows.filter(r=>r.close>0&&r.volume!==null&&r.turnoverValue!==null&&r.change!==null).length>100;
}
// Quotes are publishable independently of the institutional report. Separate
// exchange pointers avoid concurrent RMW writes and never merge different days.
export async function publishOfficialQuotes(market:Market,date:string,rows:any[],refetched=true){
 if(!taipeiTradingCandidates(90).includes(date)||!completeOfficialQuotes(rows,date))return false;
 const key=`market-quotes:latest:${market}`,old=await readSnapshot<any>(key);
 if(old?.data?.date>date||(!refetched&&old?.data?.date===date))return true;
 const revision=await financialRevision(rows,'quotes');
 if(old?.data?.date===date && (old.data.financialRevision||await financialRevision(old.data.rows,'quotes'))===revision)return true;
 const checkedAt=new Date().toISOString();
 await writeSnapshot(key,{market,date,checkedAt,financialRevision:revision,rows:rows.map(({raw,...r}:any)=>r)},date);
 return true;
}
export async function readLatestOfficialQuotes(){
 const [tw,tp]=await Promise.all(['twse','tpex'].map(m=>readSnapshot<any>(`market-quotes:latest:${m}`)));
 const date=[tw?.data?.date,tp?.data?.date].filter(Boolean).sort().at(-1);if(!date)return null;
 const markets=[tw,tp].filter(s=>s?.data?.date===date),coverage={twse:tw?.data?.date===date,tpex:tp?.data?.date===date};
 const checkedAt=markets.map(s=>s!.data.checkedAt).sort().at(-1);
 return {date,marketDate:date,checkedAt,fetchedAt:checkedAt,quoteRevision:JSON.stringify(markets.map(s=>[s!.data.market,s!.data.checkedAt])),
  marketCoverage:coverage,dateValidation:'official-quotes-v1',institutionalDate:null,
  source:coverage.twse&&coverage.tpex?'TWSE＋TPEx 官方每日收盤行情':coverage.twse?'TWSE 官方每日收盤行情（TPEx 未完成）':'TPEx 官方每日收盤行情（TWSE 未完成）',
  warnings:coverage.twse&&coverage.tpex?[]:[coverage.twse?'TPEx 行情未完成，僅顯示 TWSE 同日官方行情':'TWSE 行情未完成，僅顯示 TPEx 同日官方行情'],
  rows:markets.flatMap(s=>s!.data.rows.map((p:any)=>({...p,id:p.symbol,market:s!.data.market==='twse'?'上市':'上櫃',changePct:p.changePercent,turnover:p.turnoverValue}))) };
}
export async function writeDatasetStatus(market:Market,date:string,prices:any[],institutions:any[],complete:boolean,errors:string[]=[],publicationPending=false){
 const quotesComplete=completeOfficialQuotes(prices,date),instComplete=Array.isArray(institutions)&&institutions.length>100&&institutions.every(r=>r.date===date)&&new Set(institutions.map(r=>r.id)).size===institutions.length;
 const actual=(rows:any[])=>[...new Set((rows||[]).map(r=>r.tradeDate||r.date).filter(Boolean))].join(',')||null;
 const data={market,requestedDate:date,checkedAt:new Date().toISOString(),complete,
  quotes:{status:quotesComplete?'COMPLETE':prices?.length?(actual(prices)!==date?'DATE_MISMATCH':'INCOMPLETE'):'UNAVAILABLE',date:actual(prices)},
  institutional:{status:instComplete?'COMPLETE':institutions?.length?(actual(institutions)!==date?'DATE_MISMATCH':'INCOMPLETE'):quotesComplete?(publicationPending?'WAITING_PUBLICATION':'FETCH_FAILED'):'UNAVAILABLE',date:actual(institutions)},
  message:complete?'行情與法人同日完成':quotesComplete?(publicationPending?'行情已更新、法人待官方發布':'行情已更新、法人來源查詢未完成，等待重試'):'官方行情尚未完整',errors:[...new Set(errors)]};
 await writeSnapshot(`market-datasets:${market}:${date}`,data,date);return data;
}
export async function readDatasetStatus(date=taipeiTradingCandidates(90)[0]){
 const [twse,tpex]=await Promise.all(['twse','tpex'].map(m=>readSnapshot<any>(`market-datasets:${m}:${date}`)));
 return {requestedDate:date,twse:twse?.data||{market:'twse',requestedDate:date,quotes:{status:'UNCHECKED',date:null},institutional:{status:'UNCHECKED',date:null}},tpex:tpex?.data||{market:'tpex',requestedDate:date,quotes:{status:'UNCHECKED',date:null},institutional:{status:'UNCHECKED',date:null}}};
}
