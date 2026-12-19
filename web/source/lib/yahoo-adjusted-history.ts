import {validateDataset} from './dataset-validation';
type Bar={date:string;symbol?:string;market?:string;open:number;high:number;low:number;close:number;volume:number;source?:string;volumeBasis?:string};
/** Vendor adjclose evidence, not an assertion that the corporate-action ledger is complete. */
export async function yahooAdjustedHistory(data:Record<string,unknown>,bars:Bar[],symbol:string,market:string){
 const indicators=data.indicators as {adjclose?:{adjclose?:unknown[]}[]},stamp=data.timestamp as number[],values=indicators?.adjclose?.[0]?.adjclose;
 const reject=(reason:string)=>({adjusted:null,adjustmentVersion:null,adjustmentTrace:{source:'Yahoo Chart adjclose',reason,rawCount:bars.length,sourceCount:Array.isArray(values)?values.length:0,acceptedCount:0}});
 if(!Array.isArray(values))return reject('YAHOO_ADJCLOSE_MISSING');
 if(!Array.isArray(stamp)||values.length!==stamp.length)return reject('YAHOO_ADJCLOSE_LENGTH_INVALID');
 const byDate=new Map(stamp.map((t,i)=>[new Date(t*1000+8*3600000).toISOString().slice(0,10),values[i]]));
 const rows=bars.map(b=>{const close=byDate.get(b.date);return typeof close==='number'&&Number.isFinite(close)&&close>0?{...b,close,open:b.open*(close/b.close),high:b.high*(close/b.close),low:b.low*(close/b.close),adjustmentFactor:close/b.close,priceMode:'adjusted',source:'Yahoo Chart adjclose ratio（供應商還原口徑）',symbol,market,adjustmentMethod:'vendor-adjclose-divided-by-vendor-close',volumeBasis:'unchanged-shares'}:null;});
 // Missing interior factors cannot be replaced by 1. Use a contiguous suffix only.
 let start=rows.length-1;while(start>=0&&rows[start])start--;const accepted=rows.slice(start+1).filter((r):r is NonNullable<typeof r>=>r!==null);if(!accepted.length)return reject('YAHOO_ADJCLOSE_NO_VALID_SUFFIX');
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify({symbol,market,raw:bars,values,events:data.events||null})))),v=>v.toString(16).padStart(2,'0')).join(''),revision='yahoo-adjclose-v1:'+hash;
 const adjusted=accepted.map(r=>({...r,corporateActionRevision:revision,adjustmentEvidence:{provider:'Yahoo Chart',field:'indicators.adjclose[0].adjclose',revision,eventLedgerComplete:false}}));
 const validation=validateDataset('adjustedPrice',{adjusted,revision},{symbol,market,raw:bars.slice(start+1)});if(!validation.valid)return reject(validation.reason||'YAHOO_ADJCLOSE_INVALID');
 return {adjusted,adjustmentVersion:revision,adjustmentTrace:{source:'Yahoo Chart adjclose',rawCount:bars.length,sourceCount:values.length,acceptedCount:adjusted.length,from:adjusted[0].date,through:adjusted.at(-1)!.date,revision,reason:start>=0?'YAHOO_ADJCLOSE_PARTIAL_SUFFIX':null,eventLedgerComplete:false}};
}

/** Apply only verified, same-session vendor ratios to the canonical OHLC.
 * Never substitute the vendor's volume for the exchange's share count. */
export function alignYahooFactors(raw:Bar[],vendor:{bars:Bar[];adjusted:VendorAdjustedRows|null},symbol:string,market:string){
 const prices=new Map(vendor.bars.map(b=>[b.date,b]));
 const factors=new Map(vendor.adjusted?.map(b=>[b.date,b]));
 const aligned=[];
 for(let i=raw.length-1;i>=0;i--){
  const bar=raw[i],price=prices.get(bar.date),row=factors.get(bar.date);
  if(!row||!price||row.symbol!==symbol||row.market!==market||price.symbol!==symbol||price.market!==market||
    Math.abs(price.close-bar.close)>.001||row.adjustmentFactor!==row.close/price.close||
    row.adjustmentEvidence?.field!=='indicators.adjclose[0].adjclose')break;
  const factor=row.adjustmentFactor;
  aligned.push({...row,open:bar.open*factor,high:bar.high*factor,low:bar.low*factor,
   close:bar.close*factor,volume:bar.volume,volumeBasis:bar.volumeBasis??'unchanged-shares',
   source:(bar.source||'日 K')+' × Yahoo Chart 還原因子'});
 }
 return aligned.length?aligned.reverse():null;
}
type VendorAdjustedRows=NonNullable<Awaited<ReturnType<typeof yahooAdjustedHistory>>['adjusted']>;
