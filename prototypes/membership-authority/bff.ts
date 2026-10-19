import {Denied,localUrl,canonical,random,uuid,signedRequest,verifyResponse,limitedBody,validatePacket,failure,type Client,type Action,type Envelope} from './protocol';
import {DEPLOYMENT_IDENTITY} from '../../lib/deployment-identity';
export const MEMBER_COOKIE='__Host-stock_lens_member',CSRF_COOKIE='__Host-stock_lens_csrf';
export type BffConfig={enabled?:boolean;mode?:string;origin:string;endpoint:string;audience:string;client:Client;timeoutMs:number;now:()=>number};
export type LocalTransport=(request:Request,signal:AbortSignal)=>Promise<Response>;
const cookie=(req:Request,name:string)=>{const values=(req.headers.get('Cookie')||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(name+'='));return values.length===1?values[0].slice(name.length+1):''};
export function createBff(cfg:BffConfig,transport:LocalTransport){
 const headers={'Cache-Control':'private, no-store','Content-Type':'application/json'};
 function configuration(){if(DEPLOYMENT_IDENTITY!=='premium-locked'||cfg.enabled!==true||cfg.mode!=='locked'||!localUrl(cfg.origin)||new URL(cfg.origin).origin!==cfg.origin||!localUrl(cfg.endpoint)||cfg.client.secret.length<32||!cfg.audience||cfg.timeoutMs<1||cfg.timeoutMs>2000)throw new Denied('MEMBER_CONFIGURATION_INVALID',503)}
 return {async handle(req:Request){try{configuration();const url=new URL(req.url);if(url.origin!==cfg.origin||url.pathname!=='/api/member-prototype')throw new Denied('BFF_ENDPOINT_INVALID');if(req.headers.get('Sec-Fetch-Site')&&req.headers.get('Sec-Fetch-Site')!=='same-origin')throw new Denied('CSRF_REJECTED');
 if(req.method==='GET'){const token=random();return Response.json({csrf:token,mode:'locked',prototype:true},{headers:{...headers,'Set-Cookie':`${CSRF_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=1800`}})}
 if(req.method!=='POST')throw new Denied('METHOD_NOT_ALLOWED',405);
 if(req.headers.get('Origin')!==cfg.origin||req.headers.get('Content-Type')!=='application/json'||!cookie(req,CSRF_COOKIE)||cookie(req,CSRF_COOKIE)!==req.headers.get('X-Stock-Lens-CSRF'))throw new Denied('CSRF_REJECTED');
 const operation=req.headers.get('X-Operation-ID');if(!uuid(operation))throw new Denied('OPERATION_ID_REQUIRED',400);
 let raw:any;try{raw=JSON.parse(await limitedBody(req))}catch(error){if(error instanceof Denied)throw error;throw new Denied('INVALID_PAYLOAD',400)}
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).some(k=>!['action','payload'].includes(k)))throw new Denied('INVALID_PAYLOAD',400);
 const session=raw.action==='login'?undefined:cookie(req,MEMBER_COOKIE);
 const packet=validatePacket({...raw,...(session?{session}:{})});if(!cfg.client.scopes.includes(packet.action as Action))throw new Denied('RPC_SCOPE_DENIED');
 const outbound=await signedRequest(cfg.endpoint,canonical(packet),cfg.client,cfg.audience,operation,cfg.now());
 const envelope:Envelope={client:cfg.client.id,keyId:cfg.client.keyId,audience:cfg.audience,timestamp:Number(outbound.headers.get('X-Member-Time')),nonce:outbound.headers.get('X-Member-Nonce')!,operation};
 const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
 try{const {upstream,value}=await Promise.race([(async()=>{const upstream=await transport(outbound,controller.signal);const value=await verifyResponse(upstream,envelope,cfg.client.secret,controller.signal);return {upstream,value}})(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new Denied('MEMBER_AUTHORITY_TIMEOUT',503))},cfg.timeoutMs)})]);
 if(!upstream.ok)return Response.json({error:typeof value.error==='string'?value.error:'MEMBER_SERVICE_UNAVAILABLE'},{status:upstream.status,headers});
 const resultHeaders=new Headers(headers);
 if(packet.action==='login'){if(typeof value.session!=='string'||!/^[0-9a-f]{64}$/.test(value.session))throw new Denied('RPC_RESPONSE_UNTRUSTED',503);resultHeaders.append('Set-Cookie',`${MEMBER_COOKIE}=${value.session}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=1800`);delete value.session;}
 if(packet.action==='logout')resultHeaders.append('Set-Cookie',`${MEMBER_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`);
 return Response.json(value,{headers:resultHeaders});
 }catch(error){if(error instanceof Denied)throw error;throw new Denied('MEMBER_AUTHORITY_UNAVAILABLE',503)}finally{if(timer)clearTimeout(timer)}
 }catch(error){return failure(error)}}};
}
