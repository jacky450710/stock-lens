/** Server-only membership adapter. A signed cookie is checked before the live Gateway session lookup. */
import {env} from 'cloudflare:workers';
import {callMembershipGateway,MemberGatewayUnavailable,type MemberOperation} from './locked-v2-supabase-gateway';

const enc=new TextEncoder();
const cookieName='__Host-stock_lens_session';
const cookieAttributes='Path=/; HttpOnly; Secure; SameSite=Lax';
const uuid='[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const tokenPattern=new RegExp(`^(?:${uuid}){2}$`);
const loginRequired=()=>Object.assign(Error('LOGIN_REQUIRED'),{status:401});
const hex=(bytes:ArrayBuffer)=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');

async function cookieKey(){
 const secret=(env as unknown as {LOCKED_V2_GATEWAY_SECRET?:string}).LOCKED_V2_GATEWAY_SECRET;
 if(!secret||secret.length<32)throw new MemberGatewayUnavailable();
 return crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
const signedMessage=(token:string)=>enc.encode('stock-lens-session-v1\n'+token);

export async function sessionHash(req:Request){
 const cookies=req.headers.get('cookie')?.split(';').map(item=>item.trim()).filter(item=>item.startsWith(cookieName+'='))??[];
 if(cookies.length!==1)throw loginRequired();
 const [version,token,signature,...extra]=cookies[0].slice(cookieName.length+1).split('.');
 if(version!=='v1'||!tokenPattern.test(token)||! /^[0-9a-f]{64}$/.test(signature)||extra.length)throw loginRequired();
 const bytes=Uint8Array.from(signature.match(/../g)!,value=>parseInt(value,16));
 if(!await crypto.subtle.verify('HMAC',await cookieKey(),bytes,signedMessage(token)))throw loginRequired();
 return hex(await crypto.subtle.digest('SHA-256',enc.encode(token)));
}

export async function sessionOperation<T=any>(req:Request,op:MemberOperation,payload:Record<string,unknown>={}){
 return callMembershipGateway<T>(op,{...payload,tokenHash:await sessionHash(req)});
}
export const expiredSessionCookie=`${cookieName}=; ${cookieAttributes}; Max-Age=0`;
export async function credentials(action:'register'|'login',email:string,password:string){
 const {member,token}=await callMembershipGateway<{member:any;token:string}>(action,{email,password});
 if(typeof token!=='string'||!tokenPattern.test(token)||!member?.id)throw Error('INVALID_GATEWAY_RESULT');
 const signature=hex(await crypto.subtle.sign('HMAC',await cookieKey(),signedMessage(token)));
 return {member,cookie:`${cookieName}=v1.${token}.${signature}; ${cookieAttributes}; Max-Age=604800`};
}
