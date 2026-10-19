/**
 * Locked V2 PostgreSQL membership adapter - server only.
 * This is a candidate adapter, not yet wired into production handlers.
 * Any missing gateway config or disabled server responds fail-closed.
 */
import {callMembershipGateway} from './locked-v2-supabase-gateway';

type Member = {id:string;email:string;role:string;status:string;remaining:number;canAnalyze:boolean};
type SessionResult={member:Member};
const encoder=new TextEncoder();
const hex=(buf:ArrayBuffer)=>Array.from(new Uint8Array(buf),x=>x.toString(16).padStart(2,'0')).join('');
async function sha256(value:string){return hex(await crypto.subtle.digest('SHA-256',encoder.encode(value)));}
async function pbkdf2(password:string,salt:string){
 const key=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveBits']);
 return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:encoder.encode(salt),iterations:100000},key,256));
}
function validCredentials(email:string,password:string){
 const normalized=email.trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)||normalized.length>254||password.length<10||password.length>256)
  throw new Error('INVALID_CREDENTIALS');
 return normalized;
}
function sessionCookie(token:string){return `stock_lens_session=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=604800`;}
export const expiredSessionCookie='stock_lens_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0';
export function extractSession(req:Request){
 return req.headers.get('cookie')?.match(/(?:^|;\s*)stock_lens_session=([^;]+)/)?.[1]??'';
}
export async function registerPostgresMember(email:string,password:string):Promise<Member>{
 email=validCredentials(email,password);
 const id=crypto.randomUUID(),salt=crypto.randomUUID();
 const passwordHash=await pbkdf2(password,salt);
 return callMembershipGateway<Member>('register',{id,email,passwordHash,salt,now:Date.now()});
}
export async function loginPostgresMember(email:string,password:string):Promise<{member:Member;cookie:string}>{
 email=email.trim().toLowerCase();
 // Server gateway must perform constant-work lookup and rate-limit login attempts.
 const answer=await callMembershipGateway<{member:Member;id:string;salt:string;passwordHash:string}>('login_lookup',{email});
 const computed=await pbkdf2(password,answer.salt);
 // Do NOT return a member or create session unless hash matches.
 // Constant-time digest comparison to avoid early-exit timing differences.
 const candidate=Uint8Array.from(computed.match(/../g)??[],v=>parseInt(v,16));
 const expected=Uint8Array.from(answer.passwordHash.match(/../g)??[],v=>parseInt(v,16));
 if(candidate.length!==32||expected.length!==32)throw new Error('INVALID_LOGIN');
 let mismatch=0;
 for(let i=0;i<32;i++)mismatch|=candidate[i]^expected[i];
 if(mismatch!==0)throw new Error('INVALID_LOGIN');
 const rawToken=crypto.randomUUID()+crypto.randomUUID();
 const tokenHash=await sha256(rawToken);
 await callMembershipGateway('create_session',{id:answer.id,tokenHash,expiresAt:Date.now()+7*86400000});
 return {member:answer.member,cookie:sessionCookie(rawToken)};
}
export async function readPostgresSession(req:Request):Promise<Member>{
 const token=extractSession(req);
 if(!token)throw new Error('LOGIN_REQUIRED');
 const tokenHash=await sha256(token);
 const result=await callMembershipGateway<SessionResult>('read_session',{tokenHash,now:Date.now()});
 return result.member;
}
export async function logoutPostgresMember(req:Request):Promise<string>{
 const token=extractSession(req);
 if(token)await callMembershipGateway('logout',{tokenHash:await sha256(token)});
 return expiredSessionCookie;
}
export async function recordPostgresAnalysis(memberId:string,stockId:string,tradeDate:string,companyName:string){
 return callMembershipGateway<{charged:number;remaining:number;previously_analyzed:boolean}>(
  'finish_analysis',{memberId,stockId,tradeDate,companyName,now:Date.now()});
}
