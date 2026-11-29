// Server-only handler. No database/API credential or password hash leaves this service.
export const SITE='appgprj_6ad569d4c89c8191a573bd4568f3bcda';
export const PROJECT='https://hjlsuzqnomxfqpskposg.supabase.co';
const enc=new TextEncoder();
const hex=(b:ArrayBuffer)=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
export const digest=async(s:string)=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
async function passwordHash(password:string,salt:string){const key=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode(salt),iterations:100000},key,256));}
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const codes:Record<string,number>={EMAIL_REGISTERED:409,LOGIN_REQUIRED:401,INVALID_LOGIN:401,RATE_LIMITED:429,ADMIN_REQUIRED:403,MEMBER_NOT_ENTITLED:403,MEMBER_EXPIRED:403,TRIAL_QUOTA_EXHAUSTED:402,IDEMPOTENCY_CONFLICT:409,INVALID_CREDENTIALS:400,INVALID_ADMIN_ACTION:400,INVALID_QUOTA:400,INVALID_EXPIRY:400,INVALID_ANALYSIS_ARGUMENT:400,CANNOT_DISABLE_SELF:400,MEMBER_NOT_FOUND:404};
class SafeError extends Error{constructor(public code:string){super(code);}}
type Settings={secret?:string;pagesSecret?:string;adminUuid?:string};
export function createGateway(settings:()=>Settings,rpc:(op:string,payload:Record<string,unknown>)=>Promise<any>){
 return async function handle(req:Request):Promise<Response>{
  if(req.method!=='POST')return json({error:'METHOD_NOT_ALLOWED'},405);
  const cfg=settings(),keyId=req.headers.get('x-stock-lens-gateway-key');
  // Legacy clients keep their original key and exact canonical message. Pages has
  // a distinct key and domain-separated message; never fall back across key IDs.
  if(keyId!==null&&keyId!=='pages-v1')return json({error:'UNAUTHORIZED'},401);
  const secret=keyId==='pages-v1'?cfg.pagesSecret:cfg.secret;
  if(!secret||secret.length<32)return json({error:keyId==='pages-v1'?'GATEWAY_PAGES_NOT_CONFIGURED':'GATEWAY_NOT_CONFIGURED'},503);
  const site=req.headers.get('x-stock-lens-site'),time=req.headers.get('x-stock-lens-time')??'',nonce=req.headers.get('x-stock-lens-nonce')??'',signature=req.headers.get('x-stock-lens-signature')??'';
  if(site!==SITE||!/^\d{13}$/.test(time)||Math.abs(Date.now()-Number(time))>60000||! /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(nonce)||! /^[0-9a-f]{64}$/.test(signature))return json({error:'UNAUTHORIZED'},401);
  let body='';try{
   const reader=req.body?.getReader();if(!reader)return json({error:'INVALID_REQUEST'},400);const chunks:Uint8Array[]=[];let length=0;
   while(true){const part=await reader.read();if(part.done)break;length+=part.value.length;if(length>16384){await reader.cancel();return json({error:'PAYLOAD_TOO_LARGE'},413);}chunks.push(part.value);}
   const bytes=new Uint8Array(length);let pos=0;for(const chunk of chunks){bytes.set(chunk,pos);pos+=chunk.length;}body=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
   const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
   if(!await crypto.subtle.verify('HMAC',key,Uint8Array.from(signature.match(/../g)!,v=>parseInt(v,16)),enc.encode((keyId==='pages-v1'?'pages-v1\n':'')+`${site}\n${time}\n${nonce}\n${body}`)))return json({error:'UNAUTHORIZED'},401);
   const request=JSON.parse(body),op=request.operation,p=request.payload;
   if(!p||typeof p!=='object'||Array.isArray(p))return json({error:'INVALID_REQUEST'},400);
   const allowed=['register','login','read_session','logout','member_state','can_read','start_analysis','finish_analysis','recent_analyses','admin_list','admin_action'];
   if(!allowed.includes(op))return json({error:'OPERATION_DENIED'},403);
   if(!(await rpc('nonce',{nonce})).claimed)return json({error:'REPLAY_REJECTED'},409);
   let result;
   if(op==='register'||op==='login'){
    const email=typeof p.email==='string'?p.email.trim().toLowerCase():'',password=typeof p.password==='string'?p.password:'';
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||password.length<10||password.length>256)
     throw new SafeError(op==='login'?'INVALID_LOGIN':'INVALID_CREDENTIALS');
    const identity=await rpc(op==='login'?'credential_lookup':'registration_limit',{email});
    if(identity?.error==='RATE_LIMITED')throw new SafeError('RATE_LIMITED');
    let id:string,credentialHash:string;
    if(op==='register'){
     id=crypto.randomUUID();const salt=crypto.randomUUID();
     credentialHash=await passwordHash(password,salt);
     await rpc('register',{id,email,salt,passwordHash:credentialHash});
    }else{
     const valid=typeof identity?.id==='string'&&typeof identity.salt==='string'&&typeof identity.passwordHash==='string'&&/^[0-9a-f]{64}$/.test(identity.passwordHash);
     credentialHash=await passwordHash(password,valid?identity.salt:'invalid-account-fixed-salt');
     const expected=valid?identity.passwordHash:'0'.repeat(64);
     let mismatch=0;
     for(let i=0;i<64;i++)mismatch|=credentialHash.charCodeAt(i)^expected.charCodeAt(i);
     if(!valid||mismatch!==0)throw new SafeError('INVALID_LOGIN');
     id=identity.id;
    }
    const token=crypto.randomUUID()+crypto.randomUUID();const tokenHash=await digest(token);
    await rpc('login_session',{id,tokenHash,credentialHash});
    const member=await rpc('session',{tokenHash,adminUuid:cfg.adminUuid});result={member,token};
   }else{
    if(typeof p.tokenHash!=='string'||! /^[0-9a-f]{64}$/.test(p.tokenHash))throw new SafeError('LOGIN_REQUIRED');
    // Never forward client-supplied identity/role/UUID; the DB resolves the session.
    const base={tokenHash:p.tokenHash,adminUuid:op==='read_session'&&p.provisionAdmin===false?undefined:cfg.adminUuid};
    if(op==='read_session')result=await rpc('session',base);
    else if(op==='member_state')result=await rpc('member_state',{...base,open:p.open===true});
    else if(op==='logout')result=await rpc('logout',base);
    else if(op==='recent_analyses')result=await rpc('recent',base);
    else if(op==='admin_list')result=await rpc('admin_list',{...base,q:p.q,status:p.status,memberId:p.memberId});
    else if(op==='admin_action')result=await rpc('admin_action',{...base,action:p.action,note:p.note,operationId:p.operationId,memberId:p.memberId,quota:p.quota,delta:p.delta,days:p.days,expiresAt:p.expiresAt});
    else result=await rpc(op==='can_read'?'can_read':op==='start_analysis'?'start':'finish',{...base,stockId:p.stockId,tradeDate:p.tradeDate,companyName:p.companyName});
   }
   return json({ok:true,data:result});
  }catch(e){const code=e instanceof SafeError?e.code:(e as any)?.safeCode||'MEMBER_SERVICE_UNAVAILABLE';return json({error:code},codes[code]??503);}
 };
}
export function restRpc(key:string,transport:typeof fetch=fetch){return async(op:string,payload:Record<string,unknown>)=>{
 const r=await transport(PROJECT+'/rest/v1/rpc/locked_v2_gateway',{method:'POST',headers:{apikey:key,Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify({p_site:SITE,p_op:op,p:payload}),signal:AbortSignal.timeout(8000)});
 const data=await r.json();if(!r.ok){const message=typeof data?.message==='string'?data.message:'';const safeCode=message.includes('duplicate key')?'EMAIL_REGISTERED':Object.keys(codes).find(c=>message===c)||'MEMBER_SERVICE_UNAVAILABLE';throw Object.assign(Error('RPC_FAILED'),{safeCode});}return data;
};}

