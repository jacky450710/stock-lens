import {validateDataset} from './dataset-validation';
/** Retain only an exactly matched, contiguous raw-date window at one published basis. */
export function adjustedWindow(raw:any[],candidate:any,symbol:string,market?:string){
 const input=candidate?.adjusted;if(!Array.isArray(input)||!input.length||!raw?.length)return null;
 const rows=input.map((r:any)=>({...r,date:r.date||r.trade_date,adjustmentFactor:r.adjustmentFactor??r.adjustment_factor,corporateActionRevision:r.corporateActionRevision||r.corporate_action_revision||candidate.revision}));
 if(candidate.symbol&&candidate.symbol!==symbol||rows.some((r:any,i:number)=>r.market&&market&&r.market!==market||i>0&&r.date<=rows[i-1].date))return null;
 const dates=new Set(rows.map((r:any)=>r.date)),matched=raw.filter(b=>dates.has(b.date));
 if(matched.length!==rows.length)return null;
 const start=raw.findIndex(b=>b.date===rows[0].date);if(start<0||raw.slice(start,start+rows.length).some((b,i)=>b.date!==rows[i].date))return null;
 const revision=rows[0].corporateActionRevision,value={adjusted:rows,revision},validation=validateDataset('adjustedPrice',value,{symbol,market,raw:matched});
 if(!validation.valid)return null;
 const complete=rows.length===raw.length&&rows.at(-1).date===raw.at(-1).date;
 return {...value,raw:matched,from:rows[0].date,through:rows.at(-1).date,validation:{...validation,complete,ratio:Math.min(1,rows.length/Math.max(60,raw.length)),reason:complete?validation.reason:'ADJUSTED_VALID_PERIOD_ONLY'}};
}
