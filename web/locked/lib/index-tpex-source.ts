import {numberOrNull,validDate} from './data-integrity';
import {boundedText} from './json-response';
import {dashboardMemo} from './screen-market-source';
import {mergeIndexDays,taipeiStamp,type IndexBar,type IndexTape} from './index-tape';

const dailyUrl='https://www.tpex.org.tw/openapi/v1/tpex_index';
const quoteUrl='https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=otc_o00.tw&json=1';
type Row=Record<string,unknown>;
const record=(value:unknown):value is Row=>!!value&&typeof value==='object'&&!Array.isArray(value);
function isoDay(value:unknown){
 const digits=String(value??'').replace(/[\s/-]/g,'');
 const iso=digits.length===7?String(1911+Number(digits.slice(0,3)))+digits.slice(3):digits;
 return iso.slice(0,4)+'-'+iso.slice(4,6)+'-'+iso.slice(6);
}

function dailyBar(date: string, values:unknown[], latest:string):IndexBar|null {
 const [open,high,low,close,volume,amount,reference]=values.map(numberOrNull);
 if(!validDate(date)||date>latest||open===null||high===null||low===null||close===null||
  low<=0||low>Math.min(open,close)||high<Math.max(open,close))return null;
 const validVolume=volume!==null&&Number.isSafeInteger(volume)&&volume>=0;
 return {date,open,high,low,close,volume:validVolume?volume:0,volumeBasisPending:!validVolume,
  turnoverValue:amount!==null&&amount>=0?amount:null,previousClose:reference!==null&&reference>0?reference:undefined};
}

export function parseFinMindTpex(doc:unknown,latest:string){
 if(!record(doc)||Number(doc.status)!==200||!Array.isArray(doc.data)||doc.data.length>550)return [];
 return doc.data.flatMap(row=>{
  if(!record(row)||row.stock_id&&row.stock_id!=='TPEx')return [];
  const bar=dailyBar(isoDay(row.date),[row.open,row.max,row.min,row.close,row.Trading_Volume,row.Trading_money],latest);
  return bar?[bar]:[];
 });
}

export function parseOfficialTpex(doc:unknown,latest:string){
 if(!Array.isArray(doc)||doc.length>370)return [];
 return doc.flatMap(row=>{
  if(!record(row))return [];
  const close=numberOrNull(row.Close),change=numberOrNull(row.Change);
  const bar=dailyBar(isoDay(row.Date),[row.Open,row.High,row.Low,row.Close,null,null,
   close!==null&&change!==null?close-change:null],latest);
  return bar?[bar]:[];
 });
}

export function parseTpexQuote(doc:unknown,day:string,clock:string){
 const row=record(doc)&&Array.isArray(doc.msgArray)?doc.msgArray[0]:null;
 if(!record(row)||row.ch&&row.ch!=='o00.tw'||row.ex&&row.ex!=='otc')return null;
 const bar=dailyBar(isoDay(row.d),[row.o,row.h,row.l,row.z,null,null,row.y],day);
 if(!bar)return null;
 // During a session the last traded price and OHLC are provisional.
 return {...bar,provisional:bar.date===day&&clock<'13:30',
  time:typeof row.t==='string'&&/^\d{2}:\d{2}:\d{2}$/.test(row.t)?row.t.slice(0,5):''};
}

async function readJson(url:string,signal:AbortSignal){
 const response=await fetch(url,{redirect:'manual',signal,headers:{Accept:'application/json','User-Agent':'Mozilla/5.0'}});
 if(!response.ok){await response.body?.cancel().catch(()=>{});throw Error('TPEX_INDEX_HTTP_'+response.status);}
 return JSON.parse(await boundedText(response,192_000)) as unknown;
}

export function readTpexDaily():Promise<IndexTape>{
 return dashboardMemo('index-TPEx-official-daily',180,async()=>{
  const taipei=taipeiStamp(Math.floor(Date.now()/1000));
  const day=taipei.slice(0,10),clock=taipei.slice(11,16);
  const [year,month]=day.split('-').map(Number);
  const start=new Date(Date.UTC(year,month-19,1)).toISOString().slice(0,10);
  const params=new URLSearchParams({dataset:'TaiwanStockPrice',data_id:'TPEx',start_date:start});
  const signal=AbortSignal.timeout(5000);
  const [history,official,quote]=await Promise.all([
   readJson('https://api.finmindtrade.com/api/v4/data?'+params,signal).then(doc=>parseFinMindTpex(doc,day)).catch(()=>[]),
   readJson(dailyUrl,signal).then(doc=>parseOfficialTpex(doc,day)).catch(()=>[]),
   readJson(quoteUrl,signal).then(doc=>parseTpexQuote(doc,day,clock)).catch(()=>null),
  ]);
  // Official daily OHLC takes precedence. Keep same-date FinMind turnover and volume.
  const bars=mergeIndexDays(quote?[quote]:[],history,official),last=bars.at(-1);
  if(!last)throw Error('TPEX_INDEX_UNAVAILABLE');
  return {asOf:last.date,bars,previous:last.previousClose??bars.at(-2)?.close??null,
   time:last.provisional?quote?.time??'':'13:30'};
 },value=>value.bars.length>0);
}
