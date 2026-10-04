const defaultEndpoint='https://bgbafoduqrbraehzzixf.supabase.co/functions/v1/stock-source';
export async function marketSourceProxy(params:Record<string,string>,timeout=18000){
 const anon=process.env.MARKET_SOURCE_PROXY_ANON_KEY;
 if(!anon)throw Error('MARKET_SOURCE_PROXY_ANON_KEY is not configured');
 const u=new URL(process.env.MARKET_SOURCE_PROXY_URL || defaultEndpoint);u.search=new URLSearchParams(params).toString();
 const r=await fetch(u,{headers:{Authorization:`Bearer ${anon}`,apikey:anon,Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(timeout)});
 if(!r.ok)throw Error(`備援資料來源回應 ${r.status}`);return r.json();
}
