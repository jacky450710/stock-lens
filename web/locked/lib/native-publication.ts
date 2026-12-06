// @ts-expect-error Hosting supplies Workers runtime bindings.
import {env} from 'cloudflare:workers';
import {readSnapshot} from './server-snapshot';
import {validDate,latestCompletedDate,assertSnapshotIntegrity} from './data-integrity';
import {assertPublication} from './publication-gate';

export const NATIVE_PUBLICATION_PROTOCOL='sites-native-publication-v1';
export type NativeDataset='price:TWSE'|'institutional:TWSE';
export function nativeDataset(key:string):NativeDataset|null{return key.startsWith('official-price-day:TWSE:')?'price:TWSE':key.startsWith('institutional-history:market:TWSE:')?'institutional:TWSE':null;}
export const nativeHeadKey=(dataset:NativeDataset)=>'native-publication:'+dataset;
function canonical(value:any):string{
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
 if(value&&typeof value==='object')return '{'+Object.keys(value).filter(k=>value[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
 return JSON.stringify(value);
}
async function hash(value:any){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(value))))].map(n=>n.toString(16).padStart(2,'0')).join('');}
export async function describeNativePublication(key:string,data:any,date:string){
 const dataset=nativeDataset(key);if(!dataset||!validDate(date)||date>latestCompletedDate()||key.split(':').at(-1)!==date||data.tradeDate!==date)throw Error('NATIVE_PUBLICATION_IDENTITY_INVALID');
 if([0,6].includes(new Date(date+'T00:00:00Z').getUTCDay()))throw Error('NATIVE_PUBLICATION_NON_SESSION_DATE');
 const rows=data.rows;if(!Array.isArray(rows)||!rows.length||rows.length>3000||data.recordCount!=null&&data.recordCount!==rows.length||data.quarantine?.length)throw Error('NATIVE_PUBLICATION_COUNT_INVALID');
 const expectedMarket=dataset==='price:TWSE'?'上市':'TWSE';if(data.market!==expectedMarket)throw Error('NATIVE_PUBLICATION_MARKET_INVALID');
 const ids=new Set<string>();for(const r of rows){const id=String(r.symbol||r.id||'');if(!(dataset==='price:TWSE'?/^\d{4,6}$/:/^[1-9]\d{3}$/).test(id)||ids.has(id)||(r.tradeDate||r.date)!==date)throw Error('NATIVE_PUBLICATION_ROW_IDENTITY_INVALID');if(r.market&&!['上市','TWSE'].includes(r.market))throw Error('NATIVE_PUBLICATION_ROW_IDENTITY_INVALID');if(dataset==='price:TWSE'&&(!Number.isSafeInteger(r.volume)||r.volume<0||!Number.isSafeInteger(r.turnoverValue)||r.turnoverValue<0)||dataset==='institutional:TWSE'&&(!['foreign','trust','dealer','total'].every(k=>Number.isSafeInteger(r[k]))||r.foreign+r.trust+r.dealer!==r.total))throw Error('NATIVE_PUBLICATION_UNITS_INVALID');ids.add(id);}
 assertSnapshotIntegrity(key,data,date,null);assertPublication(key,data,date,null);
 const source=data.source||rows[0].source;if(typeof source!=='string'||!source)throw Error('NATIVE_PUBLICATION_SOURCE_MISSING');
 const contentHash=await hash([...rows].sort((a,b)=>String(a.symbol||a.id).localeCompare(String(b.symbol||b.id))));
 const descriptor={protocol:NATIVE_PUBLICATION_PROTOCOL,dataset,source,tradeDate:date,recordCount:rows.length,contentHash};
 return {...descriptor,revision:await hash(descriptor),completeness:data.completeness==='complete'?'complete':'partial',verified:true};
}
export async function verifyNativePublication(key:string,data:any,date:string,expected=data.publication){
 const actual=await describeNativePublication(key,data,date);
 if(expected&&(['protocol','dataset','source','tradeDate','recordCount','contentHash','revision'] as const).some(k=>expected[k]!==actual[k]))throw Error('NATIVE_PUBLICATION_CHECKSUM_MISMATCH');
 return actual;
}
/** Immutable dated snapshot first; a monotonic head becomes visible only after readback.
 * A lost response between those steps leaves a full unlisted generation, never half rows.
 */
export async function activateNativePublication(key:string,stored:any){
 const dataset=nativeDataset(key);if(!dataset)return null;
 const publication=await verifyNativePublication(key,stored.data,stored.dataDate);
 const db=(env as any).DB,headKey=nativeHeadKey(dataset),old=await readSnapshot<any>(headKey,true);
 if(old?.data.tradeDate===publication.tradeDate&&old.data.revision!==publication.revision)throw Error('NATIVE_PUBLICATION_REVISION_REVIEW_REQUIRED');
 if(old?.data.tradeDate>publication.tradeDate)return publication;
 if(old?.data.revision===publication.revision&&old.data.generation===stored.generation)return publication;
 const head={...publication,snapshotKey:key,generation:stored.generation,publishedAt:new Date(stored.updatedAt).toISOString()};
 const payload=JSON.stringify(head);
 await db.prepare('INSERT INTO data_snapshots (key,payload,data_date,updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,data_date=excluded.data_date,updated_at=excluded.updated_at WHERE data_snapshots.data_date<excluded.data_date OR (data_snapshots.data_date=excluded.data_date AND data_snapshots.payload=?)').bind(headKey,payload,head.tradeDate,stored.updatedAt,payload).run();
 const active=await readSnapshot<any>(headKey,true);
 if(!active||active.data.tradeDate<head.tradeDate||active.data.tradeDate===head.tradeDate&&active.data.revision!==head.revision)throw Error('NATIVE_PUBLICATION_HEAD_CONFLICT');
 return publication;
}
/** Read-only metadata: exact head -> completed snapshot pointer binding; no upstream fetch. */
export async function nativePublicationVersions(only?:NativeDataset){
 const result:any[]=[];
 for(const dataset of (only?[only]:['price:TWSE','institutional:TWSE']) as NativeDataset[]){
  const saved=await readSnapshot<any>(nativeHeadKey(dataset),true),p=saved?.data;
  if(!p)continue;
  if(p.protocol!==NATIVE_PUBLICATION_PROTOCOL||p.dataset!==dataset||!validDate(p.tradeDate)||p.tradeDate>latestCompletedDate()||!Number.isSafeInteger(p.recordCount)||p.recordCount<1||p.recordCount>3000||!/^[a-f0-9]{64}$/.test(p.contentHash)||!/^[a-f0-9]{64}$/.test(p.revision)||p.snapshotKey!==(dataset==='price:TWSE'?'official-price-day:TWSE:':'institutional-history:market:TWSE:')+p.tradeDate)throw Error('NATIVE_PUBLICATION_HEAD_INVALID');
  if(p.verified!==true||p.revision!==await hash({protocol:p.protocol,dataset:p.dataset,source:p.source,tradeDate:p.tradeDate,recordCount:p.recordCount,contentHash:p.contentHash}))throw Error('NATIVE_PUBLICATION_HEAD_INVALID');
  const row=await (env as any).DB.prepare('SELECT payload,data_date,updated_at FROM data_snapshots WHERE key=?').bind(p.snapshotKey).first();
  if(!row||row.payload!==p.generation||row.data_date!==p.tradeDate)throw Error('NATIVE_PUBLICATION_HEAD_UNBOUND');
  const {generation,snapshotKey,...view}=p;result.push(view);
 }
 return result;
}
