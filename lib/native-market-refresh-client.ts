'use client';
// Direct official read-through only. Historical D1 Writer remains separately disabled.
let pending:Promise<any>|null=null,last=0;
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
 window.dispatchEvent(new CustomEvent(NATIVE_UPDATE_STATUS,{detail:data}));if(!data.errorCode)window.dispatchEvent(new Event(NATIVE_PUBLICATION_CHANGED));return data;})().finally(()=>{pending=null;});return pending;
}
