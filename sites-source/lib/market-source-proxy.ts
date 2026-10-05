// The Worker entry supplies request bindings; pure parsers stay usable in Node.
let bindings:Record<string,any>={};
export function bindMarketSourceEnvironment(value:Record<string,any>){bindings=value}
const defaultEndpoint='https://bgbafoduqrbraehzzixf.supabase.co/functions/v1/stock-source';
export function marketSourceConfiguration(){
 const key=bindings.MARKET_SOURCE_PROXY_ANON_KEY || process.env.MARKET_SOURCE_PROXY_ANON_KEY;
 const url=bindings.MARKET_SOURCE_PROXY_URL || process.env.MARKET_SOURCE_PROXY_URL;
 return {urlConfigured:!!url,credentialConfigured:!!key,endpoint:url?new URL(url).origin+new URL(url).pathname:defaultEndpoint,
  requiredBindings:['MARKET_SOURCE_PROXY_URL','MARKET_SOURCE_PROXY_ANON_KEY'],headers:['Authorization: Bearer <legacy Supabase anon JWT>','apikey: <same anon key>','Accept: application/json'],service:'Supabase stock-source Edge Function'};
}
export async function marketSourceProxy(params:Record<string,string>,timeout=18000){
 const anon=bindings.MARKET_SOURCE_PROXY_ANON_KEY || process.env.MARKET_SOURCE_PROXY_ANON_KEY;
 if(!anon)throw Error('MARKET_SOURCE_PROXY_ANON_KEY is not configured');
 const u=new URL(bindings.MARKET_SOURCE_PROXY_URL || process.env.MARKET_SOURCE_PROXY_URL || defaultEndpoint);u.search=new URLSearchParams(params).toString();
 const r=await fetch(u,{headers:{Authorization:`Bearer ${anon}`,apikey:anon,Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(timeout)});
 if(!r.ok)throw Error(`備援資料來源回應 ${r.status}`);return r.json();
}
