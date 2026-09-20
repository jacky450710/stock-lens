'use client';

const TRIAL_ORIGIN='https://stock-lens-trial-jacky.jacky450710.chatgpt.site';

if(typeof window!=='undefined'&&new URLSearchParams(location.search).get('trialEmbed')==='1'&&!(window as any).__stockLensTrialFetch){
 (window as any).__stockLensTrialFetch=true;
 document.documentElement.dataset.trialEmbed='true';
 const originalFetch=window.fetch.bind(window);
 window.fetch=async (input:RequestInfo|URL,init?:RequestInit)=>{
  const raw=typeof input==='string'?input:input instanceof URL?input.href:input.url;
  const url=new URL(raw,location.origin);
  if(url.pathname!=='/api/stock'||((url.searchParams.get('history')==='1'||url.searchParams.get('secondary')==='1')&&(init?.method||'GET')==='GET'))return originalFetch(input,init);
  const requestId=crypto.randomUUID();
  const result=await new Promise<{status:number;body:unknown}>((resolve,reject)=>{
   const receive=(event:MessageEvent)=>{
    if(event.origin!==TRIAL_ORIGIN||event.data?.type!=='stock-lens:trial-analysis-result'||event.data.requestId!==requestId)return;
    clearTimeout(timeout);window.removeEventListener('message',receive);resolve(event.data);
   };
   const timeout=window.setTimeout(()=>{window.removeEventListener('message',receive);reject(Error('試用分析服務逾時，請稍後重試。'))},90000);
   window.addEventListener('message',receive);
   window.parent.postMessage({type:'stock-lens:trial-analysis',requestId,id:url.searchParams.get('id'),force:url.searchParams.get('refresh')==='1'},TRIAL_ORIGIN);
  });
  return new Response(JSON.stringify(result.body),{status:result.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
 };
}
