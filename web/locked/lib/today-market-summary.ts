import {boundedText} from './json-response';
import {benchmarkFromCloses,latestBenchmarkFromCloses,type MarketBenchmark,type MarketBenchmarkClose} from './market-strength';
import {numberOrNull,validDate} from './data-integrity';
export type IndexReading={date:string;close:number;changePoints?:number;changePercent:number;source:string};
export type ForeignReading={date:string;amount:number;scope:string;source:string};
export type TodayMarketSummary={index:IndexReading|null;foreign:ForeignReading|null;errors:string[]};
export function marketIndexReading(input:unknown, target:string):IndexReading|null {
 if(!input||typeof input!=='object')return null;
 const row=input as Record<string,unknown>,date=String(row.date||row.tradeDate||'');
 const close=numberOrNull(row.close),points=numberOrNull(row.changePoints);
 if(!validDate(date)||date!==target||close===null||points===null||close<=0||close-points<=0)return null;
 return {date,close,changePoints:points,changePercent:points/(close-points)*100,source:'NAS R2 / TAIEX'};
}
function iso(value:unknown){const s=String(value||'');if(/^\d{8}$/.test(s))return s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6);const m=s.match(/^(\d{3,4})\/(\d{2})\/(\d{2})$/);return m?`${Number(m[1])+(m[1].length===3?1911:0)}-${m[2]}-${m[3]}`:s;}
type Report={stat?:string;date?:string;fields?:string[];data?:unknown[][]};
/** FMTQIK supplies the index close and change in points, NOT percent. */
const officialHistory=new Map<string,IndexReading[]>();
export function parseTaiex(report:Report,target:string):IndexReading|null{
 if(report.stat!=='OK'||!Array.isArray(report.fields)||!Array.isArray(report.data))return null;
 const fields=report.fields,di=fields.indexOf('日期'),ci=fields.indexOf('發行量加權股價指數'),pi=fields.indexOf('漲跌點數');if([di,ci,pi].some(i=>i<0))return null;
 const rows=report.data.flatMap(r=>{const date=iso(r[di]),close=numberOrNull(r[ci]),points=numberOrNull(r[pi]);if(!validDate(date)||date>target||close===null||close<=0||points===null||close-points<=0)return [];return [{date,close,changePoints:points,changePercent:points/(close-points)*100,source:'TWSE FMTQIK / TAIEX'}];});rows.sort((a,b)=>a.date.localeCompare(b.date));
 if(rows.length){if(officialHistory.size>=6)officialHistory.delete(officialHistory.keys().next().value!);officialHistory.set(target,rows);}
 return rows.at(-1)||null;
}
export function parseOfficialForeign(report:Report,target:string):ForeignReading|null{
 if(report.stat!=='OK'||iso(report.date)!==target||!Array.isArray(report.fields)||!Array.isArray(report.data))return null;
 const ni=report.fields.indexOf('單位名稱'),bi=report.fields.indexOf('買進金額'),si=report.fields.indexOf('賣出金額'),ni2=report.fields.indexOf('買賣差額');if([ni,bi,si,ni2].some(i=>i<0))return null;
 const label=(r:unknown[])=>String(r[ni]).replace(/\s/g,'');
 const net=(row:unknown[])=>{
  const buy=numberOrNull(row[bi]),sell=numberOrNull(row[si]),amount=numberOrNull(row[ni2]);
  return buy!==null&&sell!==null&&amount!==null&&Number.isSafeInteger(amount)&&buy>=0&&sell>=0&&buy-sell===amount?amount:null;
 };
 const inclusive=report.data.filter(r=>/^外資及陸資/.test(label(r))&&/含外資自營商/.test(label(r))&&!/不含/.test(label(r)));
 const rows=inclusive.length?inclusive:report.data.filter(r=>/^外資及陸資/.test(label(r)));
 if(rows.length!==1)return null;
 const base=net(rows[0]);if(base===null)return null;
 const dealers=report.data.filter(r=>/^外資自營商(合計)?$/.test(label(r)));
 const extra=!inclusive.length&&dealers.length===1&&label(rows[0]).includes('不含')?net(dealers[0]):null;
 return {date:target,amount:base+(extra??0),scope:inclusive.length||extra!==null?'外資（含外資自營商）':label(rows[0])+'（上市）',source:'TWSE BFI82U'};
}
function yahooIndexCloses(doc:unknown,target:string){
 const result=(doc as {chart?:{result?:{meta?:{symbol?:string};timestamp?:number[];indicators?:{quote?:{close?:unknown[]}[]}}[]}})?.chart?.result?.[0];if(result?.meta?.symbol!=='^TWII')return [];
 const rows=(Array.isArray(result.timestamp)?result.timestamp:[]).flatMap((ts,i)=>{const date=new Date(ts*1000).toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}),close=numberOrNull(result.indicators?.quote?.[0]?.close?.[i]);return validDate(date)&&date<=target&&close!==null&&close>0?[{date,close}]:[];}).sort((a,b)=>a.date.localeCompare(b.date));return rows;
}
export function parseYahooTaiex(doc:unknown,target:string):IndexReading|null{
 const rows=yahooIndexCloses(doc,target);const current=rows.at(-1),previous=rows.at(-2);return current&&previous?{...current,changePoints:current.close-previous.close,changePercent:(current.close/previous.close-1)*100,source:'Yahoo ^TWII / TAIEX'}:null;
}

const pendingBenchmarks=new Map<string,Promise<MarketBenchmark|null>>();
const benchmarkCache=new Map<string,MarketBenchmark>();
export async function indexBenchmark(date:string,official?:MarketBenchmarkClose|null,history:MarketBenchmarkClose[]=[]){
 const localCloses=[...history,...(officialHistory.get(date)||[])];
 const local=benchmarkFromCloses(localCloses,date,official);
 if(local)return local;
 const key=date+':'+(official?.close??'')+':'+(official?.changePercent??'');
 const cached=benchmarkCache.get(key);if(cached)return cached;
 const pending=pendingBenchmarks.get(key);if(pending)return pending;
 const task=(async()=>{
  const end=Date.parse(date+'T16:00:00Z')/1000;
  const signal=AbortSignal.timeout(5000),query='?interval=1d&period1='+String(end-75*86400)+'&period2='+String(end);
  let fallback=latestBenchmarkFromCloses(localCloses,date,official);
  for(const host of ['query1.finance.yahoo.com','query2.finance.yahoo.com']){
   if(signal.aborted)break;
   try{
    const response=await fetch('https://'+host+'/v8/finance/chart/%5ETWII'+query,{headers:{Accept:'application/json','User-Agent':'Mozilla/5.0'},signal,redirect:'manual'});
    if(!response.ok){await response.body?.cancel();continue;}
    const value=latestBenchmarkFromCloses([...yahooIndexCloses(JSON.parse(await boundedText(response,256_000)),date),...localCloses],date,official);
    if(value?.date===date){if(benchmarkCache.size>=32)benchmarkCache.delete(benchmarkCache.keys().next().value!);benchmarkCache.set(key,value);return value;}
    if(value&&(!fallback||value.date>fallback.date))fallback=value;
   }catch{/* Prefer the latest valid local or upstream trading day. */}
  }
  return fallback;
 })().catch(()=>null).finally(()=>pendingBenchmarks.delete(key));
 pendingBenchmarks.set(key,task);return task;
}
/** Read-only, bounded external requests. No cookie/token bootstrap, persistence or writes. */
export async function readTodayMarketSummary(target:string,transport:typeof fetch=fetch):Promise<TodayMarketSummary>{
 if(!validDate(target))throw Error('MARKET_DATE_INVALID');const compact=target.replaceAll('-',''),errors:string[]=[],signal=AbortSignal.timeout(5000);
 async function json(url:string,label:string){try{const r=await transport(url,{cache:'no-store',redirect:'manual',signal,headers:{Accept:'application/json','User-Agent':'Mozilla/5.0','Cache-Control':'no-cache'}});if(!r.ok){await r.body?.cancel();throw Error(label+'_HTTP_'+r.status);}return JSON.parse(await boundedText(r,256_000));}catch(e){errors.push(e instanceof Error&&/^[A-Z][A-Z0-9_]+$/.test(e.message)?e.message:label+'_UNAVAILABLE');return null;}}
 const [indexDoc,foreignDoc]=await Promise.all([json(`https://www.twse.com.tw/exchangeReport/FMTQIK?response=json&date=${compact}`,'TAIEX'),json(`https://www.twse.com.tw/fund/BFI82U?response=json&dayDate=${compact}&type=day`,'BFI82U')]);
 let index=indexDoc?parseTaiex(indexDoc,target):null;const foreign=foreignDoc?parseOfficialForeign(foreignDoc,target):null;
 if(index?.date!==target){const doc=await json('https://query1.finance.yahoo.com/v8/finance/chart/%5ETWII?interval=1d&range=1mo','TAIEX_YAHOO');const backup=doc?parseYahooTaiex(doc,target):null;if(backup&&(!index||backup.date>index.date))index=backup;}
 if(!index)errors.push('TAIEX_READING_UNAVAILABLE');if(!foreign)errors.push('OFFICIAL_FOREIGN_UNAVAILABLE');return {index,foreign,errors};
}
/** 70% breadth, 30% TAIEX momentum; -2.5% maps to maximum fear momentum. */
export function marketSentiment(up:number,down:number,indexChange:number|null){const breadth=up+down>0?down/(up+down)*100:null;if(breadth===null)return null;if(indexChange===null)return Math.round(breadth);const momentum=Math.max(0,Math.min(100,50-indexChange*20));return Math.round(.7*breadth+.3*momentum);}
