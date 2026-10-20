import {assertSiteConfiguration} from './site-mode';
import {sessionOperation,sessionHash,expiredSessionCookie} from './locked-v2-postgres-member-adapter';
import {MemberGatewayError} from './locked-v2-supabase-gateway';
import {chineseStockName} from './stock-display';
import {jsonUtf8} from './json-response';
export {locked} from './site-mode';
export class AccessError extends Error{constructor(message:string,public status=403,public code=status===401?'LOGIN_REQUIRED':status===402?'TRIAL_QUOTA_EXHAUSTED':'MEMBER_ACCESS_DENIED'){super(message)}}
export function sameOrigin(req:Request){if(req.headers.get('origin')!==new URL(req.url).origin)throw new AccessError('跨站操作已拒絕',403,'MEMBER_CSRF_REJECTED')}
export async function digest(s:string){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),n=>n.toString(16).padStart(2,'0')).join('')}
const memberSessions=new WeakMap<object,Request>();
export async function authenticated(req:Request,_options:{provisionAdmin?:boolean}={}){assertSiteConfiguration();const member=await sessionOperation(req,'read_session',{provisionAdmin:_options.provisionAdmin!==false});if(!member?.id)throw new AccessError('請先登入',401);memberSessions.set(member,req);return member;}
export async function requireAdmin(req:Request){const m=await authenticated(req);if(m.role!=='admin'||m.status==='suspended')throw new AccessError('沒有管理權限');return m;}
export async function assertMemberStockAccess(m:any,symbol:string,date:string|null){assertSiteConfiguration();const req=memberSessions.get(m);if(!req)throw new AccessError('請先登入',401);return sessionOperation(req,'can_read',{stockId:symbol,tradeDate:date});}
export async function canReadStock(req:Request,symbol:string,date:string|null){assertSiteConfiguration();return sessionOperation(req,'can_read',{stockId:symbol,tradeDate:date});}
export async function startAnalysis(req:Request,symbol='',date:string|null=null){assertSiteConfiguration();return sessionOperation(req,'start_analysis',{stockId:symbol,tradeDate:date});}
export async function finishAnalysis(_id:string,symbol:string,date:string,request:Request){assertSiteConfiguration();return sessionOperation(request,'finish_analysis',{stockId:symbol,tradeDate:date,companyName:chineseStockName(symbol)});}
export async function logout(req:Request){assertSiteConfiguration();try{await sessionHash(req)}catch{return;}await sessionOperation(req,'logout');}
export async function sendVerification(){return false;}
export async function verify(){throw new AccessError('驗證信尚未啟用',503);}
export function failure(e:unknown){
 let status=503,message='會員服務暫時無法完成操作',errorCode='MEMBER_SERVICE_UNAVAILABLE';
 const messages:Record<string,string>={LOGIN_REQUIRED:'請先登入或重新登入',INVALID_LOGIN:'Email 或密碼錯誤',RATE_LIMITED:'操作過於頻繁，請稍後再試',ADMIN_REQUIRED:'沒有管理權限',MEMBER_NOT_ENTITLED:'會員尚未開通或已停用',TRIAL_QUOTA_EXHAUSTED:'免費試用次數已用完',INVALID_CREDENTIALS:'請輸入有效 Email 與至少 10 字元密碼',EMAIL_REGISTERED:'此 Email 已註冊',IDEMPOTENCY_CONFLICT:'操作識別碼已使用',INVALID_ADMIN_ACTION:'不支援的管理操作',INVALID_QUOTA:'額度格式不正確',INVALID_EXPIRY:'到期時間格式不正確',CANNOT_DISABLE_SELF:'無法停用目前管理員'};
 if(e instanceof AccessError){status=e.status;message=e.message;errorCode=e.code;}
 else if(e instanceof MemberGatewayError){status=e.status;message=messages[e.code]||'會員操作未完成';errorCode=messages[e.code]?e.code:'MEMBER_SERVICE_UNAVAILABLE';}
 else if((e as any)?.status===401){status=401;message='請先登入或重新登入';errorCode='LOGIN_REQUIRED';}
 return jsonUtf8({error:message,errorCode,autoRetry:false},{status,headers:{'Cache-Control':'private, no-store'}});
}
export {expiredSessionCookie};
