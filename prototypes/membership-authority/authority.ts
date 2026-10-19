import {Denied,localUrl,limitedBody,verifyRequest,validatePacket,sign,sha,seal,unseal,random,signedResponse,failure,safeError,type Client,type Envelope,type Packet} from './protocol';
import type {LocalStore} from './sqlite-store';
// Dependency injection reuses unmodified lib/membership.ts in the isolated tests.
export type Members={verifyLogin:(email:string,password:string)=>Promise<any>;login:(email:string,password:string)=>Promise<any>;readMember:(id:string)=>Promise<any>;assertMemberStockAccess:(m:any,symbol:string,date:string)=>Promise<any>;finishAnalysis:(id:string,symbol:string,date:string)=>Promise<any>;recentAnalyses:(id:string,limit?:number)=>Promise<any[]>};
export type AuthorityConfig={enabled?:boolean;mode?:string;endpoint:string;audience:string;clients:readonly Client[];receiptKey:Uint8Array;adminMemberId?:string;now:()=>number};
const publicMember=(m:any)=>({id:m.id,role:m.role,status:m.status,remaining:m.remaining,credits:m.credits,canAnalyze:m.canAnalyze});
const usable=(m:any)=>{if(!m||m.status==='suspended'||m.status==='pending'||m.status==='expired')throw new Denied('MEMBER_UNAVAILABLE',403);return m};
export function createAuthority(cfg:AuthorityConfig,store:LocalStore,members:Members){
 const sameKey=(a:Uint8Array,b:Uint8Array)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
 function configuration(){if(cfg.enabled!==true||cfg.mode!=='locked'||!localUrl(cfg.endpoint)||!cfg.audience||cfg.audience.length>120||cfg.receiptKey.length!==32||!cfg.clients.length||new Set(cfg.clients.map(c=>c.id)).size!==cfg.clients.length||cfg.clients.some(c=>!/^[-a-z0-9]{3,60}$/.test(c.id)||!/^[-a-z0-9]{1,60}$/.test(c.keyId)||c.secret.length<32||!c.scopes.length)||cfg.clients.some((c,i)=>sameKey(c.secret,cfg.receiptKey)||cfg.clients.slice(i+1).some(other=>sameKey(c.secret,other.secret))))throw new Denied('MEMBER_CONFIGURATION_INVALID',503)}
 async function subject(packet:Packet,client:Client,now:number){const s=store.session(await sha(packet.session!),client.id,now);if(!s)throw new Denied('SESSION_INVALID',401);return usable(await members.readMember(s.member_id))}
 async function execute(packet:Packet,member:any,client:Client,now:number){
  if(packet.action==='login'){usable(await members.verifyLogin(packet.payload.email as string,packet.payload.password as string));const m=usable(await members.login(packet.payload.email as string,packet.payload.password as string));const token=random();store.addSession(await sha(token),client.id,m.id,now);return {member:publicMember(m),session:token};}
  if(packet.action==='logout'){store.removeSession(await sha(packet.session!),client.id);return {loggedOut:true};}
  if(packet.action==='me')return {member:publicMember(member)};
  if(packet.action==='authorize'){await members.assertMemberStockAccess(member,packet.payload.symbol as string,packet.payload.tradeDate as string);return {member:publicMember(member),authorized:true};}
  if(packet.action==='consume'){await members.finishAnalysis(member.id,packet.payload.symbol as string,packet.payload.tradeDate as string);return {member:publicMember(await members.readMember(member.id)),analyzed:true};}
  if(packet.action==='history')return {rows:await members.recentAnalyses(member.id,25)};
  if(member.role!=='admin'||member.id!==cfg.adminMemberId)throw new Denied('ADMIN_REQUIRED');
  // Minimal read-only admin demonstration; no quota/member update operation exists.
  return {admin:true,member:publicMember(member)};
 }
 return {async handle(req:Request){let envelope:Envelope|undefined,client:Client|undefined;try{
  configuration();if(req.url!==cfg.endpoint)throw new Denied('RPC_ENDPOINT_INVALID');
  client=cfg.clients.find(c=>c.id===req.headers.get('X-Member-Client'));if(!client)throw new Denied('RPC_CLIENT_UNKNOWN');
  const body=await limitedBody(req);envelope=await verifyRequest(req,body,client,cfg.audience,cfg.now());
  let raw:unknown;try{raw=JSON.parse(body)}catch{throw new Denied('INVALID_PAYLOAD',400)}const packet=validatePacket(raw);
  if(!client.scopes.includes(packet.action))throw new Denied('RPC_SCOPE_DENIED');
  const c=client,e=envelope;
  const result=await store.transaction(async()=>{
   const now=cfg.now();if(Math.abs(now-e.timestamp)>30_000)throw new Denied('RPC_REQUEST_EXPIRED');
   if(store.nonceUsed(c.id,e.nonce,now))throw new Denied('RPC_REPLAY');
   // Login can authenticate with password only; every other call derives subject from
   // its NEW client-scoped authority session, never a supplied member/role header.
   const fingerprint=await sign(cfg.receiptKey,body),aad=c.id+':'+e.operation;
   const mutating=['login','logout','consume'].includes(packet.action);
   const receipt=mutating?store.receipt(c.id,e.operation,now):undefined;
   // A logout whose response was lost can acknowledge the exact prior revocation
   // without reactivating the session or returning identity/entitlements.
   if(packet.action==='logout'&&receipt){if(receipt.fingerprint!==fingerprint)throw new Denied('IDEMPOTENCY_CONFLICT',409);const saved=await unseal(cfg.receiptKey,receipt.ciphertext,aad);store.claimNonce(c.id,e.nonce,now);return saved;}
   const member=packet.action==='login'?null:await subject(packet,c,now);
   if(receipt){if(receipt.fingerprint!==fingerprint)throw new Denied('IDEMPOTENCY_CONFLICT',409);const saved=await unseal(cfg.receiptKey,receipt.ciphertext,aad);if(packet.action==='login'){const s=store.session(await sha(saved.session),c.id,now);if(!s)throw new Denied('SESSION_INVALID',401);saved.member=publicMember(usable(await members.readMember(s.member_id)))}else if(saved.member)saved.member=publicMember(member);store.claimNonce(c.id,e.nonce,now);return saved;}
   let output;try{output=await execute(packet,member,c,now)}catch(error){const x=error as {status?:number};if(typeof x.status==='number'&&!(error instanceof Denied))throw new Denied(x.status===401?'MEMBER_AUTH_FAILED':x.status===402?'QUOTA_EXHAUSTED':'MEMBER_OPERATION_DENIED',x.status);throw error;}
   store.claimNonce(c.id,e.nonce,now);
   if(mutating)store.saveReceipt(c.id,e.operation,fingerprint,await seal(cfg.receiptKey,output,aad),now);
   return output;
  });return await signedResponse(result,200,envelope,client.secret);
 }catch(error){const e=safeError(error);return envelope&&client?signedResponse({error:e.code},e.status,envelope,client.secret):failure(e)}}};
}
