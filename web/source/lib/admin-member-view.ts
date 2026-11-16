/** Presentation only: authorization and quota remain authoritative on the server. */
export type AdminMember={id:string;email:string;role:string;status:string;verified:boolean|number;quota:number;used:number;remaining:number;analysis_count:number;opens_count:number;last_login_at:number|null;last_analysis_at:number|null;expires_at:number};
export const ADMIN_FILTERS=[['all','全部'],['active','付費中'],['trial','免費試用'],['unverified','待驗證'],['suspended','已暫停']] as const;
export function emailVerified(m:AdminMember){return m.verified===true||m.verified===1;}
export function filterAdminMembers(members:AdminMember[],query:string,status:string){const q=query.trim().toLocaleLowerCase();return members.filter(m=>m.email.toLocaleLowerCase().includes(q)&&(status==='all'||status==='unverified'&&!emailVerified(m)||status==='active'&&m.status==='active'&&m.role!=='admin'||status==='trial'&&m.status==='trial'&&m.role!=='admin'||status==='suspended'&&m.status==='suspended'));}
export function adminMemberCounts(members:AdminMember[]){return {total:members.length,paid:members.filter(m=>m.status==='active'&&m.role!=='admin').length,trial:members.filter(m=>m.status==='trial'&&m.role!=='admin').length,suspended:members.filter(m=>m.status==='suspended').length};}
export function adminMemberStatus(m:AdminMember){return m.status==='suspended'?{label:'已暫停',tone:'danger'}:m.role==='admin'?{label:'管理員',tone:'admin'}:m.status==='active'?{label:'已開通',tone:'active'}:m.status==='trial'?{label:'免費試用',tone:'trial'}:m.status==='expired'?{label:'已到期',tone:'expired'}:{label:'待開通',tone:'pending'};}
export function adminFailureHint(status:number,code:string,message=''){
 if(code==='CANNOT_DISABLE_SELF')return {message:'不能暫停目前登入的管理員帳號，請改選其他會員。',login:false};
 if(code==='MEMBER_CSRF_REJECTED')return {message:'請從本站重新整理管理後台後再操作。',login:false};
 if(status===401||code==='LOGIN_REQUIRED')return {message:'登入狀態已失效，請重新登入管理員帳號。',login:true};
 if(status===403||code==='ADMIN_REQUIRED'||code==='MEMBER_ACCESS_DENIED')return {message:'此帳號沒有管理員權限，請使用已授權的管理員帳號登入。',login:true};
 if(code==='SOURCE_READONLY_DIAGNOSTIC_MODE')return {message:'此站僅提供資料讀取；會員管理請使用會員鎖版的管理後台。',login:false};
 if(/^SITE_/.test(code))return {message:'會員服務尚未完成連線設定，請由網站管理者檢查服務設定後重新整理。',login:false};
 if(status===503||code==='MEMBER_SERVICE_UNAVAILABLE')return {message:'會員服務目前無法完成連線，請稍後重新整理；若持續發生，請檢查會員 Gateway 的連線設定或服務狀態。',login:false};
 return {message:message||'操作未完成，請稍後再試。',login:false};
}
export class AdminRequestError extends Error{login:boolean;status:number;constructor(status:number,code:string,message=''){const hint=adminFailureHint(status,code,message);super(hint.message);this.login=hint.login;this.status=status;}}
export async function adminRequest(url:string,init:RequestInit={}){let response:Response;try{response=await fetch(url,{...init,cache:'no-store'});}catch(e){if((e as Error)?.name==='AbortError')throw e;throw new AdminRequestError(503,'MEMBER_SERVICE_UNAVAILABLE');}let result:any;try{result=await response.json();}catch{throw new AdminRequestError(response.status>=400?response.status:503,'MEMBER_SERVICE_UNAVAILABLE');}if(!response.ok)throw new AdminRequestError(response.status,result.errorCode||'',result.error||'');return result;}
