import {withLockedApi} from '@/lib/locked-request-access';
import {sameOrigin,failure,AccessError,expiredSessionCookie,logout} from '@/lib/membership';
import {credentials,sessionOperation} from '@/lib/locked-v2-postgres-member-adapter';

async function GETImpl(req:Request){
 try{
  const params=new URL(req.url).searchParams;
  if(params.has('verify'))throw new AccessError('Email 驗證尚未啟用',503);
  const state=await sessionOperation(req,'member_state',{open:params.get('open')==='1'});
  return Response.json({...state,locked:true,verificationAvailable:false});
 }catch(error){return failure(error);}
}

async function readPayload(req:Request){
 if(Number(req.headers.get('content-length'))>16384)throw new AccessError('請求過大',413);
 const reader=req.body?.getReader();
 if(!reader)throw new AccessError('請求格式不正確',400);
 const decoder=new TextDecoder();
 let size=0,raw='';
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   size+=value.byteLength;
   if(size>16384){await reader.cancel();throw new AccessError('請求過大',413);}
   raw+=decoder.decode(value,{stream:true});
  }
 }finally{reader.releaseLock();}
 try{
  const payload=JSON.parse(raw+decoder.decode());
  if(payload&&typeof payload==='object'&&!Array.isArray(payload))return payload;
 }catch{}
 throw new AccessError('請求格式不正確',400);
}

async function POSTImpl(req:Request){
 try{
  sameOrigin(req);
  const {action,email,password,passwordConfirm}=await readPayload(req);
  if(action==='logout'){
   try{await logout(req);}catch(error){if((error as {status?:number})?.status!==401)throw error;}
   return Response.json({ok:true},{headers:{'Set-Cookie':expiredSessionCookie}});
  }
  if(action==='verify')throw new AccessError('驗證信尚未啟用，帳號可正常使用',503);
  if(action!=='signup'&&action!=='login')throw new AccessError('不支援的操作',400);
  if(action==='signup'&&password!==passwordConfirm)throw new AccessError('兩次輸入的密碼不一致',400);
  const login=action==='login';
  const account=typeof email==='string'?email.trim():'';
  const secret=typeof password==='string'?password:'';
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(account)||account.length>254||secret.length<10||secret.length>256){
   if(login)throw new AccessError('帳號或密碼錯誤',401,'INVALID_LOGIN');
   throw new AccessError('請輸入有效 Email 與至少 10 字元密碼',400,'INVALID_CREDENTIALS');
  }
  const result=await credentials(login?'login':'register',account,secret);
  return Response.json({member:result.member,verificationSent:false},{headers:{'Set-Cookie':result.cookie}});
 }catch(error){return failure(error);}
}
export const GET=withLockedApi(GETImpl);
export const POST=withLockedApi(POSTImpl);
