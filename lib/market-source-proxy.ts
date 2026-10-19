import {env} from 'cloudflare:workers';
export async function marketSourceProxy(params:Record<string,string>,timeout=18000){
 const endpoint=(env as any).MARKET_PROXY_ENDPOINT,token=(env as any).MARKET_PROXY_TOKEN;
 if(!endpoint)throw Error('INDEPENDENT_MARKET_PROXY_NOT_CONFIGURED');
 const u=new URL(endpoint);u.search=new URLSearchParams(params).toString();
 const r=await fetch(u,{headers:{...(token?{Authorization:`Bearer ${token}`}:{ }),Accept:'application/json'},signal:AbortSignal.timeout(timeout)});
 if(!r.ok)throw Error(`備援資料來源回應 ${r.status}`);return r.json();
}
