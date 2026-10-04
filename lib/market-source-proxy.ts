const endpoint='https://bgbafoduqrbraehzzixf.supabase.co/functions/v1/stock-source';
const anon='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJnYmFmb2R1cXJicmFlaHp6aXhmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODg3MTA0NjQsImV4cCI6MjEwNDI4NjQ2NH0.OVPyomPwcBRhxWWRtvK8109zMUrRLEiVqQM33czApf4';
export async function marketSourceProxy(params:Record<string,string>,timeout=18000){
 const u=new URL(endpoint);u.search=new URLSearchParams(params).toString();
 const r=await fetch(u,{headers:{Authorization:`Bearer ${anon}`,apikey:anon,Accept:'application/json'},signal:AbortSignal.timeout(timeout)});
 if(!r.ok){
  if(params.kind==='tpex-daily-close'){
   const detail=await r.json().catch(()=>null);
   throw Error(`TPEx backend HTTP ${r.status}: ${JSON.stringify(detail).slice(0,4000)}`);
  }
  throw Error(`備援資料來源回應 ${r.status}`);
 }
 return r.json();
}
