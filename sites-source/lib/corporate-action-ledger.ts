import {readSnapshot,writeSnapshot} from './server-snapshot';
import {officialJSON} from './official-market-source';
import {parseOfficialStockActions} from './official-stock-actions';
import {adjustmentActions,type AdjustmentAction} from './timeframes';
import {UpstreamRequestError} from './upstream-data';

export const ACTION_VERSION='corporate-actions-v1';
export const actionKey=(id:string)=>`${ACTION_VERSION}:${id}`;
export type ActionLedger={version:string;symbol:string;market:string;coverageFrom:string;coverageThrough:string;complete:boolean;actions:AdjustmentAction[];revision:string;source:string;checkedAt:string;nextCheckAt:number;families:any[];fallbackUsed:boolean};
export type EventFetcher=(dataset:string,id:string,start:string)=>Promise<any[]>;
const families=[
 {name:'dividend-rights',dataset:'TaiwanStockDividendResult',definition:['exRight/TWT49U','資料日期','股票代號','除權息前收盤價','除權息參考價']},
 {name:'capital-reduction',dataset:'TaiwanStockCapitalReductionReferencePrice',definition:['reducation/TWTAUU','恢復買賣日期','股票代號','停止買賣前收盤價格','恢復買賣參考價']},
 {name:'split-consolidation',dataset:'TaiwanStockSplitPrice',definition:['split/TWTCAU','恢復買賣日期','ETF代號','停止買賣前收盤價格','恢復買賣參考價']},
 {name:'par-value',dataset:'TaiwanStockParValueChange',definition:['change/TWTB8U','恢復買賣日期','股票代號','停止買賣前收盤價格','恢復買賣參考價']},
];
export async function contentRevision(value:unknown){const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');}
export function safeFailure(error:unknown){
 if(error instanceof UpstreamRequestError)return `UPSTREAM_HTTP_${error.httpStatus??'NETWORK'}`;
 const message=error instanceof Error?error.message:'';
 const http=message.match(/\bHTTP_(\d{3})\b/);if(http)return 'UPSTREAM_HTTP_'+http[1];
 return /^(INVALID_|EMPTY_|NATIVE_|RAW_|OFFICIAL_|ACTION_|CORPORATE_|SNAPSHOT_)[A-Z0-9_]+$/.test(message)?message:'SOURCE_UNAVAILABLE';
}
function validDate(value:string){const date=new Date(value+'T00:00:00Z');return /^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;}
export function normalizeActions(actions:AdjustmentAction[],start:string,end:string){
 if(!validDate(start)||!validDate(end)||start>end)throw Error('INVALID_ACTION_COVERAGE');
 const dates=new Map<string,AdjustmentAction>();
 for(const a of actions){
  if(!validDate(a.date)||a.date<start||a.date>end||!Number.isFinite(a.factor)||a.factor<=0||!a.source)throw Error('INVALID_ACTION_REFERENCE');
  if(a.beforePrice!==undefined&&(!Number.isFinite(a.beforePrice)||a.beforePrice<=0)||a.afterPrice!==undefined&&(!Number.isFinite(a.afterPrice)||a.afterPrice<=0))throw Error('INVALID_ACTION_REFERENCE');
  if(a.beforePrice&&a.afterPrice&&Math.abs(a.afterPrice/a.beforePrice-a.factor)>1e-10)throw Error('INVALID_ACTION_FACTOR');
  const prior=dates.get(a.date);if(prior&&Math.abs(prior.factor-a.factor)>1e-10)throw Error('ACTION_REFERENCE_CONFLICT');
  dates.set(a.date,a);
 }
 return [...dates.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
export async function validatedLedger(value:ActionLedger|null|undefined,id:string,market:string){
 if(!value||value.version!==ACTION_VERSION||value.symbol!==id||value.market!==market||value.complete!==true||!Array.isArray(value.actions)||value.families?.length!==4||!families.every(f=>value.families.some(p=>p.name===f.name&&p.status==='COMPLETE'&&p.source)))return null;
 try{const actions=normalizeActions(value.actions,value.coverageFrom,value.coverageThrough);if(await contentRevision(actions.map(a=>[a.date,a.factor]))!==value.revision)return null;return {...value,actions};}catch{return null;}
}
export const covers=(value:ActionLedger|null,start:string,end:string)=>!!value&&value.complete&&value.coverageFrom<=start&&value.coverageThrough>=end;
function yearRanges(start:string,end:string){const ranges:{start:string;end:string}[]=[];for(let year=Number(start.slice(0,4));year<=Number(end.slice(0,4));year++)ranges.push({start:year===Number(start.slice(0,4))?start:year+'-01-01',end:year===Number(end.slice(0,4))?end:year+'-12-31'});return ranges;}
async function officialFamily(id:string,start:string,end:string,definition:string[],force:boolean){
 const output:AdjustmentAction[]=[];
 // Year-bounded requests avoid a huge all-market 11-year response. All chunks
 // must validate; missing chunks never prove that no event occurred.
 for(const range of yearRanges(start,end)){
  const u=new URL('https://www.twse.com.tw/rwd/zh/'+definition[0]);u.search=new URLSearchParams({startDate:range.start.replaceAll('-',''),endDate:range.end.replaceAll('-',''),response:'json'}).toString();
  const key=`${ACTION_VERSION}:proof:${id}:${definition[0]}:${range.start}:${range.end}`,saved=await readSnapshot<any>(key);
  const historical=range.end<new Date(Date.now()-31*86400000).toISOString().slice(0,10);
  if(!force&&saved?.data?.verified&&Array.isArray(saved.data.actions)&&(historical||Date.now()-saved.updatedAt<6*3600000)){output.push(...normalizeActions(saved.data.actions,range.start,range.end));continue;}
  const actions=parseOfficialStockActions(await officialJSON(u.toString()),definition,id,range.start,range.end);
  await writeSnapshot(key,{verified:true,actions,source:'TWSE '+definition[0],from:range.start,through:range.end},range.end);output.push(...actions);
 }
 return output;
}
export async function updateActionLedger(id:string,market:string,start:string,end:string,fm:EventFetcher,force=false){
 const stored=await readSnapshot<ActionLedger>(actionKey(id)),previous=await validatedLedger(stored?.data,id,market);
 if(!force&&covers(previous,start,end)&&Date.now()<previous!.nextCheckAt)return {ledger:previous!,attempts:[],cache:'HIT'};
 // Recheck a rolling tail for late/corrected events, while retaining verified
 // older references. Force explicitly reconciles the entire covered range.
 const cutoff=new Date(Date.parse((previous?.coverageThrough||end)+'T00:00:00Z')-30*86400000).toISOString().slice(0,10);
 const from=!force&&previous&&previous.coverageFrom<=start?(cutoff>start?cutoff:start):start;
 const attempts:any[]=[];
 const parts=await Promise.all(families.map(async f=>{
  let events:AdjustmentAction[]|null=null,source='',fallbackUsed=false;
  if(market==='上市')try{events=await officialFamily(id,from,end,f.definition,force);source='TWSE '+f.definition[0];attempts.push({family:f.name,source,status:'COMPLETE',count:events.length});}catch(error){attempts.push({family:f.name,source:'TWSE '+f.definition[0],status:'FAILED',code:safeFailure(error)});}
  if(events===null)try{
   const global=f.name==='split-consolidation'||f.name==='par-value';
   const rows=await fm(f.dataset,global?'':id,from);if(!Array.isArray(rows))throw Error('INVALID_ACTION_SCHEMA');
   if(rows.some(r=>!r.stock_id||!validDate(r.date)))throw Error('INVALID_ACTION_SCHEMA');
   if(!global&&rows.some(r=>String(r.stock_id)!==id))throw Error('INVALID_ACTION_SYMBOL');
   const selected=rows.filter(r=>String(r.stock_id)===id&&r.date>=from&&r.date<=end);
   const parsed=adjustmentActions(selected,'FinMind '+f.dataset+' official reference prices');if(parsed.length!==selected.length)throw Error('INVALID_ACTION_REFERENCE');
   events=normalizeActions(parsed,from,end);source='FinMind '+f.dataset;fallbackUsed=market==='上市';attempts.push({family:f.name,source,status:'COMPLETE',count:events.length});
  }catch(error){attempts.push({family:f.name,source:'FinMind '+f.dataset,status:'FAILED',code:safeFailure(error)});}
  return {name:f.name,events,source,fallbackUsed};
 }));
 if(parts.some(p=>p.events===null)){
  const error=Object.assign(Error('CORPORATE_ACTIONS_INCOMPLETE'),{attempts});throw error;
 }
 const old=previous&&previous.coverageFrom<=start?previous.actions.filter(a=>a.date<from&&a.date>=start):[];
 const actions=normalizeActions([...old,...parts.flatMap(p=>p.events!)],start,end),revision=await contentRevision(actions.map(a=>[a.date,a.factor]));
 const ledger:ActionLedger={version:ACTION_VERSION,symbol:id,market,coverageFrom:start,coverageThrough:end,complete:true,actions,revision,source:[...new Set(parts.map(p=>p.source))].join('; '),checkedAt:new Date().toISOString(),nextCheckAt:Date.now()+6*3600000,families:parts.map(p=>({name:p.name,source:p.source,status:'COMPLETE'})),fallbackUsed:parts.some(p=>p.fallbackUsed)};
 await writeSnapshot(actionKey(id),ledger,end);return {ledger,attempts,cache:'MISS'};
}
