/**
 * Locked V2 server-only membership gateway.
 * This module is intentionally NOT wired into production routes yet.
 * It fails closed until an isolated Supabase Edge Function has been deployed
 * with matching per-Site authentication and explicit server-only config.
 * Never import it in client-side components.
 */
import {env} from 'cloudflare:workers';

export type MemberOperation =
  | 'register' | 'login_lookup' | 'create_session' | 'read_session'
  | 'logout' | 'member_state' | 'finish_analysis'
  | 'recent_analyses' | 'admin_action' | 'verify_email';

export class MemberGatewayUnavailable extends Error {
  constructor(message='獨立會員服務尚未完成安全配置') { super(message); }
}

const hex = (bytes: Uint8Array) =>
  Array.from(bytes).map((n)=>n.toString(16).padStart(2,'0')).join('');

async function hmac(secret: string, payload: string): Promise<string> {
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),
    {name:'HMAC',hash:'SHA-256'},false,['sign']);
  return hex(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(payload))));
}

export async function callMembershipGateway<T>(
  operation: MemberOperation,
  payload: Record<string, unknown>,
): Promise<T> {
  const cfg=env as unknown as Record<string, string | undefined>;
  const endpoint=cfg.LOCKED_V2_MEMBER_GATEWAY_URL;
  const siteId=cfg.LOCKED_V2_SITE_ID;
  const secret=cfg.LOCKED_V2_GATEWAY_SECRET;
  const gatewayJwt=cfg.LOCKED_V2_GATEWAY_JWT;
  if (!endpoint || !siteId || !secret || secret.length < 32 || !gatewayJwt)
    throw new MemberGatewayUnavailable();
  let url: URL;
  try { url=new URL(endpoint); } catch { throw new MemberGatewayUnavailable(); }
  if(url.protocol!=='https:' || url.hostname!=='hjlsuzqnomxfqpskposg.supabase.co' ||
     url.pathname!=='/functions/v1/locked-v2-member-gateway' || url.username || url.password ||
     url.search || url.hash)
    throw new MemberGatewayUnavailable();
  const requestId=crypto.randomUUID();
  const timestamp=Date.now();
  const requestBody=JSON.stringify({operation,payload});
  const signTarget=`${siteId}\n${timestamp}\n${requestId}\n${requestBody}`;
  const signature=await hmac(secret,signTarget);
  let response: Response;
  try {
    response=await fetch(url.toString(),{
      method:'POST',
      headers:{
        'Content-Type':'application/json',
        'Authorization':`Bearer ${gatewayJwt}`,
        'Cache-Control':'no-store',
        'X-Stock-Lens-Site':siteId,
        'X-Stock-Lens-Time':String(timestamp),
        'X-Stock-Lens-Nonce':requestId,
        'X-Stock-Lens-Signature':signature,
      },
      body:requestBody,
      signal:AbortSignal.timeout(10000),
    });
  } catch {
    throw new MemberGatewayUnavailable();
  }
  if(!response.ok) throw new MemberGatewayUnavailable();
  const result=await response.json() as {ok?:boolean; data?:T};
  if(result?.ok!==true) throw new MemberGatewayUnavailable();
  return result.data as T;
}
