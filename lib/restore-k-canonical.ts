import {validDailyBar,type DailyRecord} from './canonical-daily';

export type RestoreActionKind='EX_RIGHT_DIVIDEND'|'CAPITAL_REDUCTION'|'SPLIT'|'MERGER'|'PAR_VALUE_CHANGE';
export type RestoreAction={date:string;beforePrice:number;afterPrice:number;factor:number;kind:RestoreActionKind;source:string;haltStart?:string};
export type UnsupportedAction={date:string;reason:'UNSUPPORTED_ACTION'|'INVALID_REFERENCE'|'DATE_NOT_IN_HISTORY'|'PREVIOUS_CLOSE_MISMATCH'|'DUPLICATE_ACTION';source:string};
const kinds=new Set<RestoreActionKind>(['EX_RIGHT_DIVIDEND','CAPITAL_REDUCTION','SPLIT','MERGER','PAR_VALUE_CHANGE']);
const dateOK=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;

/** A price gap is never an action. Every factor needs an identified source and reference prices. */
export function restoreKCanonical(raw:DailyRecord[],input:unknown[],symbol:string){
 if(!raw.length)return {symbol,records:null,actions:[] as RestoreAction[],unsupported:[] as UnsupportedAction[],status:'NO_VERIFIED_ACTIONS' as const};
 if(raw.some((b,i)=>!dateOK(b.date)||(i>0&&raw[i-1].date>=b.date)||!validDailyBar(b)))throw Error('INVALID_RAW_HISTORY');
 const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
 if(raw.at(-1)!.date>today)throw Error('FUTURE_RAW_HISTORY');
 const actions:RestoreAction[]=[],unsupported:UnsupportedAction[]=[],seen=new Set<string>();
 for(const item of input||[]){
  const a=item as any,date=String(a?.date||''),source=String(a?.source||'');
  const kind:RestoreActionKind|undefined=kinds.has(a?.kind)?a.kind:!a?.kind&&source==='FinMind TaiwanStockDividendResult corporate action reference price'?'EX_RIGHT_DIVIDEND':undefined;
  const fail=(reason:UnsupportedAction['reason'])=>unsupported.push({date,source,reason});
  if(!kind||!source||!dateOK(date)||date>today){fail('UNSUPPORTED_ACTION');continue}
  if(seen.has(date)){fail('DUPLICATE_ACTION');continue}seen.add(date);
  const index=raw.findIndex(b=>b.date>=date);
  if(index<1||raw[index].date!==date){fail('DATE_NOT_IN_HISTORY');continue}
  const beforePrice=Number(a.beforePrice),afterPrice=Number(a.afterPrice);
  const halted=kind==='PAR_VALUE_CHANGE'&&dateOK(a.haltStart)&&a.haltStart<date;
  const lastTrade=halted?raw.slice(0,index).filter(b=>b.date<a.haltStart&&b.volume>0).at(-1):raw[index-1];
  const prior=lastTrade?.close;
  if(!Number.isFinite(beforePrice)||!Number.isFinite(afterPrice)||beforePrice<=0||afterPrice<=0){fail('INVALID_REFERENCE');continue}
  if(prior===undefined||Math.abs(prior-beforePrice)>Math.max(.03,beforePrice*.0001)||
   halted&&raw.some(b=>b.date>=a.haltStart&&b.date<date&&b.volume>0)){fail('PREVIOUS_CLOSE_MISMATCH');continue}
  actions.push({date,beforePrice,afterPrice,factor:afterPrice/beforePrice,kind,source,...(halted?{haltStart:a.haltStart}:{})});
 }
 actions.sort((a,b)=>a.date.localeCompare(b.date));
 // An unknown action changes the price basis before its date. Exclude that
 // earlier interval rather than presenting a partially adjusted series as complete.
 const lastUnsupported=unsupported.filter(a=>dateOK(a.date)).map(a=>a.date).sort().at(-1);
 const safeRaw=raw.filter(b=>(!lastUnsupported||b.date>=lastUnsupported)&&
  !actions.some(a=>a.haltStart&&b.date>=a.haltStart&&b.date<a.date&&b.volume===0));
 // No source-proven coverage interval means the result is explicitly partial.
 if(!actions.length||!safeRaw.length)return {symbol,records:null,actions,unsupported,status:'NO_VERIFIED_ACTIONS' as const};
 const safeActions=actions.filter(a=>a.date>safeRaw[0].date);
 let factor=1,index=safeActions.length-1;
 const records=safeRaw.map(b=>({...b,rawOHLC:{open:b.open,high:b.high,low:b.low,close:b.close},adjustedOHLC:null as any,adjustmentFactor:1,source:'verified corporate action reference prices'}));
 for(let i=records.length-1;i>=0;i--){
  const b=records[i];while(index>=0&&b.date<safeActions[index].date){factor*=safeActions[index].factor;index--}
  b.adjustmentFactor=factor;
  b.open*=factor;b.high*=factor;b.low*=factor;b.close*=factor;
  b.adjustedOHLC={open:b.open,high:b.high,low:b.low,close:b.close};
  if(!validDailyBar(b))throw Error('INVALID_ADJUSTED_OHLC');
 }
 return {symbol,records,actions,unsupported,status:'PARTIAL_COVERAGE' as const};
}
