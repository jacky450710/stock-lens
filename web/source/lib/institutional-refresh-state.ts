import {analyzeFlow,type ChipRow} from './flow-analysis';
import type {Bar} from './analysis';
import {assertInstitutionalShares} from './institutional-units';
import {validateDataset} from './dataset-validation';
import {validDate} from './data-integrity';
type RecordValue=Record<string,unknown>;
const record=(value:unknown):RecordValue=>value!==null&&typeof value==='object'&&!Array.isArray(value)?value as RecordValue:{};
function evidence(state:RecordValue){const ds=record(record(state.datasets).institutional),value=record(ds.value),days=Array.isArray(value.days)?value.days:[];return {ds,value,days,date:String(ds.dataDate||state.institutionalDataDate||'')};}
/** A delayed secondary response must not replace a larger verified continuation. */
export function mergeInstitutionalRefresh(previous:RecordValue,next:RecordValue){
 if(previous.id!==next.id||previous.market!==next.market)return previous;
 const a=evidence(previous),b=evidence(next),context={symbol:String(previous.id),market:String(previous.market)};
 if(a.value.calendarVerified===true&&a.days.length&&validateDataset('institutional',a.value,context).valid&&(a.date>b.date||a.date===b.date&&a.days.length>=b.days.length))return previous;
 return {...previous,flowAnalysis:next.flowAnalysis,institutionalHistory:next.institutionalHistory,institutionalCalendar:next.institutionalCalendar,institutionalDataDate:next.institutionalDataDate,institutionalDate:next.institutionalDate,institutionalHistoryDays:next.institutionalHistoryDays,institutionalAnomaly:next.institutionalAnomaly,institutionalAnomalies:next.institutionalAnomalies,needsInstitutionalRefresh:next.needsInstitutionalRefresh,datasets:{...record(previous.datasets),institutional:record(next.datasets).institutional}};
}
/** Only validated, exact-stock continuation dates can update public analysis state. */
export function applyInstitutionalContinuation(previous:RecordValue,incoming:RecordValue){
 if(previous.id!==incoming.symbol||previous.market!==incoming.market||incoming.verified!==true||!Array.isArray(incoming.calendarDates)||!Array.isArray(incoming.days))return previous;
 const calendar=incoming.calendarDates,anchor=String(incoming.date||'');
 if(calendar.length!==60||new Set(calendar).size!==60||calendar.at(-1)!==anchor||!validDate(anchor)||calendar.some((d,i)=>typeof d!=='string'||!validDate(d)||i>0&&d<=String(calendar[i-1])))return previous;
 const old=evidence(previous);if(old.date>anchor||old.value.generationId)return previous;
 const days=new Map<string,RecordValue>();
 try{
  for(const value of [...(Array.isArray(previous.institutionalHistory)?previous.institutionalHistory.filter(v=>record(v).id===previous.id&&record(v).market===previous.market):[]),...incoming.days]){
   const row=record(value),date=String(row.date||'');if(!calendar.includes(date))continue;
   if(row.id!==previous.id||row.market!==previous.market||!row.source)return previous;assertInstitutionalShares(row);
   const prior=days.get(date);if(prior&&['foreign','trust','dealer','total','source'].some(k=>prior[k]!==row[k]))return previous;days.set(date,row);
  }
 }catch{return previous;}
 const history=[...days.values()].sort((a,b)=>String(a.date).localeCompare(String(b.date))),missingDates=calendar.filter(d=>!days.has(String(d))),complete=missingDates.length===0;
 if(!history.length)return previous;
 const source=history.some(r=>String(r.source).startsWith('FinMind'))?'官方逐日資料／FinMind（Owner 個人研究備援）':previous.market==='上櫃'?'TPEx 官方逐日資料':'TWSE T86 官方逐日資料',value={...old.value,days:history,calendarDates:calendar,historyDays:history.length,unit:'shares',calendarVerified:true,missingDates,complete,windows:[] as ReturnType<typeof analyzeFlow>['institutionalPeriods'],errors:Array.isArray(old.value.errors)?old.value.errors.filter(v=>missingDates.includes(String(record(v).date))):[]},validation=validateDataset('institutional',value,{symbol:String(previous.id),market:String(previous.market)});
 if(!validation.valid)return previous;
 const flow=analyzeFlow((Array.isArray(previous.bars)?previous.bars:[]) as Bar[],[] as ChipRow[],source,new Date(),history,calendar as string[]);
 value.windows=flow.institutionalPeriods;
 return {...previous,institutionalHistory:history,institutionalCalendar:calendar,institutionalHistoryDays:history.length,institutionalDataDate:anchor,institutionalDate:anchor,flowAnalysis:flow,needsInstitutionalRefresh:!complete,datasets:{...record(previous.datasets),institutional:{value,source,dataDate:anchor,status:complete?'ready':'partial',stale:false,errorReason:complete?null:'INSTITUTIONAL_HISTORY_PARTIAL',validation}}};
}
