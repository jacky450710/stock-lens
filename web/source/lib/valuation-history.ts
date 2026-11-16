import {officialPublicRead} from './official-public-read';
import {disclosureDate} from './fundamental-normalization';
import {latestCompletedDate} from './data-integrity';
import {percentile} from './peer-pe';
export type PeObservation={date:string;pe:number;source:string};
export function historicalPeSummary(input:PeObservation[],asOf=latestCompletedDate()){
 const rows=[...new Map(input.filter(r=>r&&disclosureDate(r.date)===r.date&&r.date<=asOf&&Number.isFinite(r.pe)&&r.pe>0&&r.pe<=1000&&/^https:\/\//.test(r.source)).map(r=>[r.date,r])).values()].sort((a,b)=>a.date.localeCompare(b.date));
 const values=rows.map(r=>r.pe).sort((a,b)=>a-b),months=new Set(rows.map(r=>r.date.slice(0,7))).size,enough=rows.length>=20;
 return {status:months>=10&&enough?'complete':rows.length?'partial':'unavailable',sampleCount:rows.length,coveredMonths:months,requestedMonths:12,from:rows[0]?.date||null,to:rows.at(-1)?.date||null,min:values[0]??null,max:values.at(-1)??null,q1:enough?percentile(values,.25):null,median:enough?percentile(values,.5):null,q3:enough?percentile(values,.75):null,rows,method:'官方歷史正本益比觀測值；Q1／中位數／Q3，不以目前 EPS 回推過去 PE'};
}
export function parseListedPeHistory(raw:any,symbol:string,name:string,month:string,source:string){
 if(raw?.stat!=='OK'||!Array.isArray(raw.fields)||!Array.isArray(raw.data)||String(raw.date).slice(0,6)!==month.replace('-',''))throw Error('OFFICIAL_PE_HISTORY_MONTH_MISMATCH');
 const title=String(raw.title||'').replace(/\s/g,''),short=name.replace(/\s/g,'');if(!short||!title.includes(short)&&String(raw.stockNo)!==symbol)throw Error('OFFICIAL_PE_HISTORY_IDENTITY_MISMATCH');
 const d=raw.fields.findIndex((v:string)=>v==='日期'),p=raw.fields.findIndex((v:string)=>v==='本益比');if(d<0||p<0)throw Error('OFFICIAL_PE_HISTORY_FIELDS');
 return raw.data.flatMap((row:any[])=>{const date=disclosureDate(row[d]),pe=typeof row[p]==='number'?row[p]:Number(String(row[p]).replaceAll(',',''));return date?.startsWith(month)&&Number.isFinite(pe)&&pe>0?[{date,pe,source}]:[];});
}
/** Historical TPEx daily reports must contain an actual date; never inject a requested date. */
export function parseOtcPeHistory(raw:any,symbol:string,requested:string,source:string){
 const table=raw?.tables?.find((t:any)=>Array.isArray(t.fields)&&Array.isArray(t.data)),fields=table?.fields||raw?.fields,rows=table?.data||raw?.aaData||raw?.data;
 const date=disclosureDate(raw?.date||raw?.Date||raw?.reportDate);if(date!==requested||!Array.isArray(rows)||!Array.isArray(fields))throw Error('OFFICIAL_PE_HISTORY_DATE_MISMATCH');
 const id=fields.findIndex((v:string)=>/代號|Code/.test(v)),p=fields.findIndex((v:string)=>/本益比|PriceEarningRatio/.test(v));if(id<0||p<0)throw Error('OFFICIAL_PE_HISTORY_FIELDS');
 return rows.flatMap((r:any[])=>{const pe=Number(String(r[p]).replaceAll(',',''));return String(r[id]).trim()===symbol&&Number.isFinite(pe)&&pe>0?[{date,pe,source}]:[];});
}
const memo=new Map<string,{at:number;task:Promise<any>}>();
export function officialPeHistory(symbol:string,market:string,name:string){
 if(market!=='上市')return Promise.resolve({...historicalPeSummary([]),errors:[{errorCode:'TPEX_HISTORICAL_PE_SOURCE_NOT_VERIFIED'}],requestedThrough:latestCompletedDate()});
 const asOf=latestCompletedDate(),key=market+':'+symbol+':'+asOf,hit=memo.get(key);if(hit&&Date.now()-hit.at<3600000)return hit.task;
 const months=Array.from({length:12},(_,i)=>{const date=new Date(asOf+'T00:00:00Z');date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()-i);return date.toISOString().slice(0,7);});
 const task=(async()=>{const observations:PeObservation[]=[],errors:{period:string;errorCode:string}[]=[],deadline=Date.now()+6500;let next=0,halt=false;
 const periods=market==='上市'?months:months.flatMap(m=>[m+'-15',m+'-01']).filter(d=>d<=asOf);
 await Promise.all(Array.from({length:2},async()=>{while(!halt&&next<periods.length&&Date.now()<deadline){const period=periods[next++],source=market==='上市'?`https://www.twse.com.tw/rwd/zh/afterTrading/BWIBBU?response=json&date=${period.replace('-','')}01&stockNo=${symbol}`:`https://www.tpex.org.tw/www/zh-tw/afterTrading/peRatio?response=json&date=${period.replaceAll('-','/')}&type=AL`;
  try{const raw=await officialPublicRead(source,'json',Math.min(2200,Math.max(200,deadline-Date.now())));observations.push(...(market==='上市'?parseListedPeHistory(raw,symbol,name,period,source):parseOtcPeHistory(raw,symbol,period,source)));}catch(e){const errorCode=e instanceof Error&&/^[A-Z0-9_]+$/.test(e.message)?e.message:'OFFICIAL_PE_HISTORY_UNAVAILABLE';errors.push({period,errorCode});if(/429|401|403|404|CONTENT_TYPE|RESPONSE_HTML/.test(errorCode))halt=true;}
 }}));return {...historicalPeSummary(observations,asOf),errors,requestedThrough:asOf};})();
 memo.set(key,{at:Date.now(),task});while(memo.size>32)memo.delete(memo.keys().next().value!);return task;
}
