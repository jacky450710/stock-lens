'use client';
import {requestOwnerPersistence,NATIVE_PERSISTENCE_PROGRESS} from './native-owner-persistence-client';
// Official reads remain independent; persistence is default-off and owner-gated.
let pending:Promise<any>|null=null,last=0;
const publishedVersions=new Map<string,{date:string;revision:string}>();
export function changedNativePublications(data:any){
 let changed=false;for(const p of data.publishedDatasets||[]){if(!['price:TWSE','institutional:TWSE'].includes(p.dataset)||p.protocol!=='sites-native-publication-v1'||p.verified!==true||!/^\d{4}-\d{2}-\d{2}$/.test(p.tradeDate)||!/^[a-f0-9]{64}$/.test(p.revision)||!/^[a-f0-9]{64}$/.test(p.contentHash)||!Number.isSafeInteger(p.recordCount)||p.recordCount<1)continue;const old=publishedVersions.get(p.dataset);if(old&&p.tradeDate<old.date)continue;if(!old||old.revision!==p.revision){publishedVersions.set(p.dataset,{date:p.tradeDate,revision:p.revision});changed=true;}}return changed;
}
export const NATIVE_UPDATE_STATUS='stock-lens-native-update-status';
export const NATIVE_PUBLICATION_CHANGED='stock-lens-native-publication-changed';
export function nativeUpdateMessage(data:any){
 if(data.errorCode)return '官方查詢未完成：'+data.errorCode;
 const sources=data.officialOnline||[];
 if(!sources.length)return '尚未確認官方線上資料';
 return sources.map((s:any)=>`${s.market||'官方'} ${s.dataset?.startsWith('institutional:')?'法人 ':''}${s.tradeDate||'暫無資料'} · ${s.networkSucceeded?'線上新取得':s.mode==='unavailable'?'來源暫不可用':'可信快取'}${s.errorCode?'（'+s.errorCode+'）':''}`).join('｜');
}
export function requestNativeMarketUpdate(force=false){
 if(pending)return pending;if(!force&&Date.now()-last<60000)return Promise.resolve(null);last=Date.now();
 pending=(async()=>{let data:any;try{const response=await fetch('/api/data-status'+(force?'?refresh=1':''),{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(16000)});data=await response.json();if(!response.ok)data={errorCode:data.errorCode||'OFFICIAL_ONLINE_UNAVAILABLE'};}catch{data={errorCode:'OFFICIAL_ONLINE_CONNECTION_FAILED'};}
 window.dispatchEvent(new CustomEvent(NATIVE_UPDATE_STATUS,{detail:data}));if(!data.errorCode&&changedNativePublications(data))window.dispatchEvent(new Event(NATIVE_PUBLICATION_CHANGED));
 // Default-off capability advertised by the server is not authorization. The
 // owner-only GET/POST route still enforces every security and recovery gate.
 if(!data.errorCode&&data.nativePersistence?.enabled===true&&data.nativePersistence?.protocol==='source-native-update-v1')void requestOwnerPersistence(force).then(async result=>{
  window.dispatchEvent(new CustomEvent(NATIVE_PERSISTENCE_PROGRESS,{detail:result}));
  if(!['current','partial'].includes(result.status))return;
  try{const response=await fetch('/api/data-status',{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(16000)});if(!response.ok||!/^application\/json(?:;|$)/i.test(response.headers.get('Content-Type')||''))return;const next=await response.json();window.dispatchEvent(new CustomEvent(NATIVE_UPDATE_STATUS,{detail:next}));if(!next.errorCode&&changedNativePublications(next))window.dispatchEvent(new Event(NATIVE_PUBLICATION_CHANGED));}catch{}
 });return data;})().finally(()=>{pending=null;});return pending;
}
