'use client';
// One shared driver per tab. Every server response acknowledges one persisted checkpoint.
// Closing/hiding the tab pauses continuation; no detached background execution is promised.
let pending:Promise<any>|null=null,last=0;
export const NATIVE_UPDATE_STATUS='stock-lens-native-update-status';
export const NATIVE_PUBLICATION_CHANGED='stock-lens-native-publication-changed';
function notify(data:any){window.dispatchEvent(new CustomEvent(NATIVE_UPDATE_STATUS,{detail:data}));}
export function nativeUpdateMessage(data:any){
 if(data.errorCode)return data.errorCode==='SOURCE_UPDATER_DISABLED'?'官方增量更新尚未啟用，保留已發布資料':data.errorCode==='SOURCE_UPDATER_RECOVERY_REQUIRED'?'官方更新等待資料復原驗證，保留已發布資料':data.errorCode==='SOURCE_UPDATER_OWNER_REQUIRED'?'僅擁有者可啟動官方更新':`官方更新未完成：${data.errorCode}`;
 const dates=(data.datasets||[]).filter((d:any)=>d.publishedDate).map((d:any)=>`${d.dataset} ${d.publishedDate}`).join('｜');
 if(data.status==='paused')return '更新已保存進度；再次開啟可繼續';
 if(data.status==='partial')return '部分來源未完成；'+dates;
 return (data.status==='running'?'官方增量更新中':'最近官方更新檢查')+(dates?'｜'+dates:'；尚未確認新資料發布');
}
export function requestNativeMarketUpdate(force=false){
 if(pending)return pending;if(!force&&Date.now()-last<60000)return Promise.resolve(null);last=Date.now();
 pending=(async()=>{
  let action=force?'force':'check',prior='';
  // Bounded foreground continuation. Failure is terminal, never automatically retried.
  for(let n=0;n<600;n++){
   if(document.hidden){notify({status:'paused'});return null;}
   let data:any;
   try{const response=await fetch('/api/source-update',{method:'POST',headers:{'Content-Type':'application/json','X-Stock-Lens-Update':'native-v1'},body:JSON.stringify({action}),cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(18000)});data=await response.json();notify(data);if(!response.ok)return data;}
   catch{data={errorCode:'SOURCE_UPDATER_CONNECTION_FAILED'};notify(data);return data;}
   const signature=JSON.stringify((data.datasets||[]).map((d:any)=>[d.dataset,d.publishedDate]));
   if(prior&&signature!==prior)window.dispatchEvent(new Event(NATIVE_PUBLICATION_CHANGED));prior=signature;
   if(!['running','paced','already-running'].includes(data.status))return data;
   action='continue';await new Promise(resolve=>setTimeout(resolve,Math.min(1500,Math.max(600,data.nextStepAfterMs||600))));
  }
  notify({status:'paused'});return null;
 })().finally(()=>{pending=null;});return pending;
}
