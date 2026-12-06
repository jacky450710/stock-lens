import {validateDataset} from './dataset-validation';
/** Diagnostic form of the existing strict window contract. Counts do not prove
 * corporate-action provenance; no factors or missing bars are generated here. */
export function inspectAdjustedWindow(raw:any[],candidate:any,symbol:string,market?:string){
 const input=candidate?.adjusted,rawRows=Array.isArray(raw)?raw:[],inputRows=Array.isArray(input)?input:[],trace:any={symbol,rawCount:Array.isArray(raw)?raw.length:0,rawFrom:rawRows[0]?.date||null,rawThrough:rawRows.at(-1)?.date||null,sourceCount:Array.isArray(input)?input.length:0,sourceFrom:inputRows[0]?.date||inputRows[0]?.trade_date||null,sourceThrough:inputRows.at(-1)?.date||inputRows.at(-1)?.trade_date||null,acceptedCount:0,from:null,through:null,revision:null,reason:null};
 const reject=(reason:string)=>({window:null,trace:{...trace,reason}});
 if(input!=null&&!Array.isArray(input))return reject('ADJUSTED_HISTORY_SCHEMA_INVALID');
 if(!Array.isArray(input)||!input.length)return reject('ADJUSTED_HISTORY_EMPTY');
 if(input.some(row=>!row))return reject('ADJUSTED_HISTORY_SCHEMA_INVALID');
 if(!Array.isArray(raw)||!raw.length)return reject('ADJUSTED_RAW_REFERENCE_MISSING');
 const supplied=input.map((r:any)=>({...r,date:r.date||r.trade_date,adjustmentFactor:r.adjustmentFactor??r.adjustment_factor,corporateActionRevision:r.corporateActionRevision||r.corporate_action_revision||candidate.revision}));
 if(candidate.symbol&&candidate.symbol!==symbol)return reject('ADJUSTED_SYMBOL_MISMATCH');
 if(supplied.some((r:any)=>r.market&&market&&r.market!==market))return reject('ADJUSTED_MARKET_MISMATCH');
 if(supplied.some((r:any,i:number)=>i>0&&r.date<=supplied[i-1].date))return reject('ADJUSTED_DATE_ORDER_INVALID');
 const suppliedCheck=validateDataset('adjustedPrice',{adjusted:supplied,revision:candidate.revision},{symbol,market});if(!suppliedCheck.valid)return reject(suppliedCheck.reason||'ADJUSTED_VALIDATION_FAILED');
 const rows=supplied.filter((r:any)=>r.date>=raw[0].date&&r.date<=raw.at(-1).date);if(!rows.length)return reject('ADJUSTED_RAW_NO_OVERLAP');
 const dates=new Set(rows.map((r:any)=>r.date)),matched=raw.filter(b=>dates.has(b.date));if(matched.length!==rows.length)return reject('ADJUSTED_RAW_DATES_MISMATCH');
 const start=raw.findIndex(b=>b.date===rows[0].date);if(start<0||raw.slice(start,start+rows.length).some((b,i)=>b.date!==rows[i].date))return reject('ADJUSTED_INTERNAL_DATE_GAP');
 const revision=rows[0].corporateActionRevision,value={adjusted:rows,revision},validation=validateDataset('adjustedPrice',value,{symbol,market,raw:matched});if(!validation.valid)return reject(validation.reason||'ADJUSTED_VALIDATION_FAILED');
 const complete=rows.length===raw.length&&rows.at(-1).date===raw.at(-1).date;
 const window={...value,sourceRecordCount:supplied.length,trimmedOutsideRawCount:supplied.length-rows.length,raw:matched,from:rows[0].date,through:rows.at(-1).date,validation:{...validation,complete,ratio:Math.min(1,rows.length/Math.max(60,raw.length)),reason:complete?validation.reason:'ADJUSTED_VALID_PERIOD_ONLY'}};
 return {window,trace:{...trace,acceptedCount:rows.length,from:window.from,through:window.through,revision,reason:window.validation.reason,validation:window.validation}};
}
export function adjustedWindow(raw:any[],candidate:any,symbol:string,market?:string){return inspectAdjustedWindow(raw,candidate,symbol,market).window;}
