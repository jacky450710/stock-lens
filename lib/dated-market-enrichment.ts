// Pure, pinned day-pair verification. No storage, credentials, provider retries,
// or alternate price/indicator formulas. Published TWSE root stays unchanged.
import {parseTwseMiIndex} from './market-daily';
import {priceIntegrity} from './data-integrity';
import {remoteCanonical,remoteSha,type RemotePublication} from './remote-market-reader';
import {analyze} from './analysis';
import {validateDataset} from './dataset-validation';
export const REFERENCE_DATE='2026-10-19',HISTORY_BASE_DATE='2026-10-16',CURRENT_DATE='2026-10-20';
export type DatedContract={version:1;market:'TWSE';date:string;previousDate:string;historyBaseDate:string;remoteRoot:string;previousPayloadSha256:string;currentPayloadSha256:string;previousCount:number;referenceCount:number;rows:Record<string,{previousRow:string;historyReference:string|null;currentReference:string|null}>};
export type DatedReferences={contract:DatedContract;rows:Map<string,any>;source:'stored'|'official-http';verified:true};
export const rawDayRow=(r:any)=>({symbol:String(r.symbol||r.id),market:'TWSE',date:r.tradeDate||r.date,open:r.open,high:r.high,low:r.low,close:r.close,volume:r.volume,turnoverValue:r.turnoverValue});
const reference=(r:any,previous:any)=>({row:rawDayRow(r),previousDate:REFERENCE_DATE,previousClose:previous.close,change:r.close-previous.close});
const historyReference=(symbol:string,close:number)=>({symbol,market:'TWSE',date:REFERENCE_DATE,previousDate:HISTORY_BASE_DATE,previousClose:close});
export function parsedOfficialDay(payload:any,date:string){
 if(payload?.stat!=='OK'||payload?.date!==date.replaceAll('-',''))throw Error('DATED_OFFICIAL_DATE_INVALID');
 const rows=parseTwseMiIndex(payload,date),result=new Map<string,any>(),seen=new Set<string>();
 if(rows.length<1000||rows.length>2000)throw Error('DATED_OFFICIAL_COUNT_INVALID');
 for(const r of rows){if(seen.has(r.symbol))throw Error('DATED_DUPLICATE_SYMBOL');seen.add(r.symbol);try{priceIntegrity(r,{market:'上市',tradeDate:date});if(!Number.isSafeInteger(r.volume)||!Number.isFinite(r.turnoverValue)||r.turnoverValue!<0)continue;result.set(r.symbol,r);}catch{/* Official missing OHLC is excluded, never zero-filled. */}}
 return result;
}
/** Build only hash commitments. This is not a recoverable market-data backup. */
export async function makeDatedContract(previousPayload:any,currentPayload:any,previousPayloadSha256:string,currentPayloadSha256:string,remoteRoot:string):Promise<DatedContract>{
 const previous=parsedOfficialDay(previousPayload,REFERENCE_DATE),current=parsedOfficialDay(currentPayload,CURRENT_DATE),rows:DatedContract['rows']={};let referenceCount=0;
 for(const [symbol,p] of previous){const r=current.get(symbol);const eligible=r&&r.previousClose!==null&&r.change!==null&&Math.abs(r.previousClose-p.close)<1e-6;
  rows[symbol]={previousRow:await remoteSha(remoteCanonical(rawDayRow(p))),historyReference:p.previousClose!==null&&p.change!==null?await remoteSha(remoteCanonical(historyReference(symbol,p.previousClose))):null,currentReference:eligible?await remoteSha(remoteCanonical(reference(r,p))):null};if(eligible)referenceCount++;
 }
 return {version:1,market:'TWSE',date:CURRENT_DATE,previousDate:REFERENCE_DATE,historyBaseDate:HISTORY_BASE_DATE,remoteRoot,previousPayloadSha256,currentPayloadSha256,previousCount:previous.size,referenceCount,rows};
}
export async function verifiedReferenceRows(input:any[],contract:DatedContract,source:DatedReferences['source']):Promise<DatedReferences>{
 if(input.length!==contract.previousCount)throw Error('DATED_REFERENCE_COUNT_INVALID');const rows=new Map<string,any>();
 for(const r of input){const symbol=String(r.symbol||r.id),expected=contract.rows[symbol];if(!expected||rows.has(symbol)||!['上市','TWSE'].includes(r.market))throw Error('DATED_REFERENCE_IDENTITY_INVALID');priceIntegrity(r,{symbol,tradeDate:REFERENCE_DATE});if(await remoteSha(remoteCanonical(rawDayRow(r)))!==expected.previousRow)throw Error('DATED_REFERENCE_HASH_INVALID');rows.set(symbol,r);}
 return {contract,rows,source,verified:true};
}
export async function withDatedReference(row:any,refs:DatedReferences|null){
 if(!refs||row.tradeDate!==CURRENT_DATE||!['上市','TWSE'].includes(row.market))return row;
 const previous=refs.rows.get(row.symbol),expected=refs.contract.rows[row.symbol]?.currentReference;
 if(!previous||!expected||await remoteSha(remoteCanonical(reference(row,previous)))!==expected)return row;
 return priceIntegrity({...row,previousClose:previous.close,previousTradeDate:REFERENCE_DATE,previousSource:'TWSE MI_INDEX dated reference',referenceEvidence:{date:REFERENCE_DATE,payloadSha256:refs.contract.previousPayloadSha256,commitment:expected,corporateActionCheck:'official-change-equals-dated-close-difference'}},{symbol:row.symbol,market:row.market,tradeDate:CURRENT_DATE,previousTradeDate:REFERENCE_DATE});
}
const enrichedCache=new WeakMap<RemotePublication,WeakMap<DatedReferences,Promise<RemotePublication>>>();
export async function referencedPublication(publication:RemotePublication,refs:DatedReferences|null){
 if(!refs)return publication;
 if(publication.date!==refs.contract.date||publication.rootHash!==refs.contract.remoteRoot)throw Error('DATED_REMOTE_ROOT_MISMATCH');
 // Derived response rows have a separate proof. rootHash still identifies only
 // the unchanged remote publication; never claim it hashes enriched fields.
 let scopes=enrichedCache.get(publication);if(!scopes){scopes=new WeakMap();enrichedCache.set(publication,scopes);}const hit=scopes.get(refs);if(hit)return hit;
 const task=(async()=>{const rows=await Promise.all(publication.rows.map(row=>withDatedReference(row,refs)));
 return {...publication,rows,referenceProof:{date:REFERENCE_DATE,payloadSha256:refs.contract.previousPayloadSha256,verifiedCount:rows.filter(r=>r.previousTradeDate===REFERENCE_DATE).length,rawPublicationRootUnchanged:true,derivedFields:['previousClose','previousTradeDate','change','changePercent']}};})();scopes.set(refs,task);try{return await task;}catch(error){scopes.delete(refs);throw error;}
}
/** One entitlement date for every resource of this stock; no credit mutation. */
export async function verifiedHistoryDate(data:any,publication:RemotePublication,refs:DatedReferences|null){
 const last=data.bars?.at(-1),original=last?.date||null;
 if(!refs||data.market!=='上市'||data.volumeUnit&&!['shares','股'].includes(data.volumeUnit)||data.bars?.length<60||![HISTORY_BASE_DATE,REFERENCE_DATE].includes(original))return original;
 const symbol=String(data.id),current=publication.rows.find(r=>r.symbol===symbol),previous=refs.rows.get(symbol),proof=refs.contract.rows[symbol];
 if(!current||!previous||current.previousTradeDate!==REFERENCE_DATE||!proof?.historyReference||!validateDataset('rawPrice',data.bars,{symbol,market:'上市'}).valid)return original;
 if(original===REFERENCE_DATE&&!['open','high','low','close','volume'].every(k=>last[k]===previous[k]))return original;
 const close=original===HISTORY_BASE_DATE?last.close:data.bars.find((b:any)=>b.date===HISTORY_BASE_DATE)?.close;
 return Number.isFinite(close)&&await remoteSha(remoteCanonical(historyReference(symbol,close)))===proof.historyReference?CURRENT_DATE:original;
}
/** Append exactly the two real verified sessions in this pinned weekend gap. */
export async function extendPinnedHistory(data:any,publication:RemotePublication,refs:DatedReferences|null){
 if(!refs||data.market!=='上市'||data.volumeUnit&&!['shares','股'].includes(data.volumeUnit)||!Array.isArray(data.bars)||!data.bars.length)return data;
 const symbol=String(data.id),last=data.bars.at(-1),current=publication.rows.find(r=>r.symbol===symbol),previous=refs.rows.get(symbol),proof=refs.contract.rows[symbol];
 if(!current||!previous||current.previousTradeDate!==REFERENCE_DATE||!proof?.historyReference)return data;
 const same=(a:any,b:any)=>['open','high','low','close','volume'].every(k=>a[k]===b[k]);
 if(last.date===CURRENT_DATE){if(!same(last,current))throw Error('DATED_HISTORY_CONFLICT');return data;}
 if(last.date!==HISTORY_BASE_DATE&&last.date!==REFERENCE_DATE)return data;
 if(last.date===REFERENCE_DATE&&!same(last,previous))throw Error('DATED_HISTORY_CONFLICT');
 const baseClose=last.date===HISTORY_BASE_DATE?last.close:data.bars.find((b:any)=>b.date===HISTORY_BASE_DATE)?.close;
 if(!Number.isFinite(baseClose)||await remoteSha(remoteCanonical(historyReference(symbol,baseClose)))!==proof.historyReference)return {...data,historyReadThrough:{verified:false,reason:'HISTORY_BASE_REFERENCE_MISMATCH',storedThrough:last.date,persistence:'none'}};
 const p=priceIntegrity({...previous,previousClose:baseClose,previousTradeDate:HISTORY_BASE_DATE},{symbol,market:'上市',tradeDate:REFERENCE_DATE,previousTradeDate:HISTORY_BASE_DATE});
 const toBar=(r:any)=>({...rawDayRow(r),market:'上市',date:r.tradeDate,tradeDate:r.tradeDate,previousClose:r.previousClose,previousTradeDate:r.previousTradeDate,change:r.change,changePct:r.changePercent,changePercent:r.changePercent,changeUnavailable:r.changeUnavailable,source:r.source,integrityVersion:r.integrityVersion});
 const bars=[...data.bars,...(last.date===HISTORY_BASE_DATE?[toBar(p)]:[]),toBar(current)];
 const validation=validateDataset('rawPrice',bars,{symbol,market:'上市'});if(!validation.valid)throw Error('DATED_HISTORY_VALIDATION_FAILED');
 const analysis=analyze(bars,symbol),adjustedDate=data.adjustedBars?.at(-1)?.date||null;
 return {...data,bars,analysis,rawPriceStale:false,priceDataDate:CURRENT_DATE,technicalDataDate:CURRENT_DATE,historyReadThrough:{verified:true,from:last.date,to:CURRENT_DATE,addedDates:bars.slice(data.bars.length).map((b:any)=>b.date),storedThrough:last.date,persistence:'response-only',referenceSource:refs.source,referencePayloadHash:refs.contract.previousPayloadSha256,adjustedThrough:adjustedDate},datasets:{...data.datasets,rawPrice:{...data.datasets?.rawPrice,value:bars,source:'verified published history + TWSE dated OHLCV',dataDate:CURRENT_DATE,validation,stale:false,fallbackUsed:false,errorReason:null,status:'ready'},technical:{...data.datasets?.technical,value:analysis,source:'existing analyze() over verified raw OHLCV',dataDate:CURRENT_DATE,stale:false,errorReason:null,status:'ready'}}};
}
