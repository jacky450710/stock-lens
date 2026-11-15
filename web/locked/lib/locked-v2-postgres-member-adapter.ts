/** Server-only PostgreSQL membership adapter. Session identity always resolves in Gateway. */
import {callMembershipGateway,type MemberOperation} from './locked-v2-supabase-gateway';
const enc=new TextEncoder();
export async function sessionHash(req:Request){const token=req.headers.get('cookie')?.match(/(?:^|;\s*)stock_lens_session=([^;]+)/)?.[1];if(!token||! /^[0-9a-f-]{72}$/i.test(token))throw Object.assign(Error('LOGIN_REQUIRED'),{status:401});return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(token))),n=>n.toString(16).padStart(2,'0')).join('');}
export async function sessionOperation<T=any>(req:Request,op:MemberOperation,payload:Record<string,unknown>={}){return callMembershipGateway<T>(op,{...payload,tokenHash:await sessionHash(req)});}
export const expiredSessionCookie='stock_lens_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0';
export async function credentials(action:'register'|'login',email:string,password:string){
 const {member,token}=await callMembershipGateway<{member:any;token:string}>(action,{email,password});
 if(!token||! /^[0-9a-f-]{72}$/i.test(token)||!member?.id)throw Error('INVALID_GATEWAY_RESULT');
 return {member,cookie:`stock_lens_session=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=604800`};
}
