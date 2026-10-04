'use client';
const cache=new Map<string,any>(),pending=new Map<string,Promise<any>>();
export function stockSummary(id:string,force=false){
 const key=`stock-summary:${id}`,hit=cache.get(key);
 if(!force&&hit&&Date.now()-hit.at<30_000)return Promise.resolve(hit.data);
 if(pending.has(key))return pending.get(key)!;
 const task=fetch('/api/stock-summary?id='+encodeURIComponent(id),{cache:force?'reload':'default'}).then(async r=>{if(!r.ok)throw Error('個股摘要暫時無法取得');const data=await r.json();cache.set(key,{at:Date.now(),data});return data}).finally(()=>pending.delete(key));
 pending.set(key,task);return task;
}
