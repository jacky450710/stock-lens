import {readSnapshot} from './server-snapshot';
import {trustedAnalysisHistory} from './stock-analysis-data';
import {validateDataset} from './dataset-validation';
import {assertInstitutionalShares} from './institutional-units';
import {latestCompletedDate,validDate} from './data-integrity';
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
export type RetainedInstitutionalDay={id:string;market:string;date:string;source:string;fetchedAt:string;foreign:number;trust:number;dealer:number;total:number;institutionalBasis?:string;[key:string]:unknown};
export function mergeRetainedInstitutional(symbol:string,through:string,...series:RetainedInstitutionalDay[][]){
 const bases=new Map<string,Map<string,RetainedInstitutionalDay>>();for(const row of series.flat()){assertInstitutionalShares(row);if(row.id!==symbol||row.market!=='上櫃'||!validDate(row.date)||row.date>through||!row.source||!Number.isFinite(Date.parse(row.fetchedAt))||Date.parse(row.fetchedAt)>Date.now()+5000)throw Error('OTC_RETAINED_INSTITUTIONAL_INVALID');const basis=row.institutionalBasis||row.source,map=bases.get(basis)||new Map<string,RetainedInstitutionalDay>(),old=map.get(row.date);if(old&&['foreign','trust','dealer','total'].some(k=>old[k]!==row[k]))throw Error('INSTITUTIONAL_DUPLICATE_DATE_CONFLICT');map.set(row.date,row);bases.set(basis,map);}
 // Different institutional definitions cannot silently become one series.
 return [...bases.values()].map(map=>[...map.values()].sort((a,b)=>a.date.localeCompare(b.date))).sort((a,b)=>b.at(-1)!.date.localeCompare(a.at(-1)!.date)||b.length-a.length)[0]||[];
}
export async function retainedOtcData(symbol:string){
 if(!/^[1-9]\d{3}$/.test(symbol))throw Error('OTC_RETAINED_SYMBOL_INVALID');const through=latestCompletedDate(),saved=await Promise.all(['stock:','v2:detail:'].map(prefix=>readSnapshot<Record<string,unknown>>(prefix+symbol,true).catch(()=>null))),prices:ReturnType<typeof trustedAnalysisHistory>[]=[],institutional:RetainedInstitutionalDay[][]=[];
 for(const snapshot of saved){if(!snapshot||snapshot.data.id!==symbol||snapshot.data.market!=='上櫃')continue;const data=snapshot.data,ds=object(data.datasets),raw=object(ds.rawPrice),inst=object(ds.institutional);if(!Number.isFinite(snapshot.updatedAt)||snapshot.updatedAt>Date.now()+5000)continue;const at=new Date(snapshot.updatedAt).toISOString();
  if(object(raw.validation).valid!==false&&!object(raw.validation).publicationFailed)try{const value=raw.value??data.bars,rows=Array.isArray(value)?value:object(value).bars;if(Array.isArray(rows)&&rows.length&&rows.length<=2000&&!rows.some(r=>r.priceMode==='adjusted'||r.adjustmentFactor!=null)){const bars=trustedAnalysisHistory(rows,symbol,'上櫃');prices.push(bars.map(r=>({...r,stale:true,fallbackUsed:true,retainedSnapshot:true,fallbackCachedAt:at})));}}catch{}
  if(object(inst.validation).valid===false||object(inst.validation).publicationFailed)continue;const rows=object(inst.value).days??data.institutionalHistory;if(!Array.isArray(rows)||!rows.length||rows.length>500)continue;try{const normalized=rows.map(row=>{const r=object(row),source=String(r.source||inst.source||'');if(r.id&&r.id!==symbol||r.symbol&&r.symbol!==symbol||r.market&&r.market!=='上櫃'||!source)throw Error('OTC_RETAINED_IDENTITY_INVALID');return {...r,id:symbol,market:'上櫃',source,fetchedAt:r.fetchedAt||at} as RetainedInstitutionalDay;});const verified=mergeRetainedInstitutional(symbol,through,normalized);if(validateDataset('institutional',verified,{symbol,market:'上櫃'}).valid)institutional.push(verified);}catch{}
 }
 return {bars:prices.sort((a,b)=>b.at(-1).date.localeCompare(a.at(-1).date)||b.length-a.length)[0]||[],days:mergeRetainedInstitutional(symbol,through,...institutional)};
}
