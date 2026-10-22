import type {Env} from './types';
import {bytes, HttpError, LIMITS, sha256} from './format';

export function signingMessage(method:string, path:string, timestamp:string, nonce:string, bodyHash:string) {
  return [method.toUpperCase(),path,timestamp,nonce,bodyHash].join('\n');
}
export async function authenticate(req:Request, body:string, env:Env, required:'admin'|'reader'|'updater') {
  if(env.SERVICE_ENABLED!=='1') throw new HttpError(503,'SERVICE_DISABLED');
  if(!env.ADMIN_KEY || !env.READER_KEY || env.ADMIN_KEY.length<32 || env.READER_KEY.length<32 || env.ADMIN_KEY===env.READER_KEY) throw new HttpError(503,'AUTH_NOT_CONFIGURED');
  const role=req.headers.get('x-key-id'), stamp=req.headers.get('x-timestamp')||'', nonce=req.headers.get('x-nonce')||'', hex=req.headers.get('x-signature')||'';
  const ci=required==='reader'&&role==='ci-reader'||required==='updater'&&role==='ci-updater';
  const now=Math.floor(Date.now()/1000);
  let secret=required==='updater'?env.UPDATER_KEY:required==='admin'?env.ADMIN_KEY:env.READER_KEY;
  if(ci){
    const until=Number(env.CI_ACCESS_UNTIL);
    if(!/^\d{10}$/.test(env.CI_ACCESS_UNTIL||'')||until<=now||until>now+10800)throw new HttpError(401,'CI_CREDENTIAL_EXPIRED');
    secret=required==='reader'?env.CI_READER_KEY:env.CI_UPDATER_KEY;
    if(!secret||secret.length<32||env.CI_READER_KEY===env.CI_UPDATER_KEY||[env.ADMIN_KEY,env.READER_KEY,env.UPDATER_KEY].includes(secret))throw new HttpError(503,'CI_AUTH_NOT_CONFIGURED');
  }else if(role===required&&required==='updater'&&(!env.UPDATER_KEY||env.UPDATER_KEY.length<32||env.UPDATER_KEY===env.ADMIN_KEY||env.UPDATER_KEY===env.READER_KEY))throw new HttpError(503,'UPDATER_NOT_CONFIGURED');
  if((role!==required&&!ci) || !/^\d{10}$/.test(stamp) || !/^[a-f0-9-]{36}$/.test(nonce) || !/^[a-f0-9]{64}$/.test(hex)) throw new HttpError(401,'UNAUTHORIZED');
  if(Math.abs(now-Number(stamp))>LIMITS.clockSkewSeconds) throw new HttpError(401,'SIGNATURE_EXPIRED');
  const url=new URL(req.url), key=await crypto.subtle.importKey('raw',bytes(secret!),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  const signature=new Uint8Array(hex.match(/../g)!.map(x=>parseInt(x,16)));
  if(!await crypto.subtle.verify('HMAC',key,signature,bytes(signingMessage(req.method,url.pathname+url.search,stamp,nonce,await sha256(body))))) throw new HttpError(401,'UNAUTHORIZED');
  const db=env.MARKET_DB, window=Math.floor(now/60), max=required==='updater'?2:required==='admin'?LIMITS.adminPerMinute:LIMITS.readerPerMinute;
  // Cryptographic verification precedes every DB access. Frontend identity headers are ignored.
  const rate=await db.prepare('INSERT INTO access_windows(role,window,hits) VALUES(?,?,1) ON CONFLICT(role,window) DO UPDATE SET hits=hits+1 WHERE hits<? RETURNING hits').bind(role,window,max).first();
  if(!rate) throw new HttpError(429,'RATE_LIMITED');
  const inserted=await db.prepare('INSERT INTO request_nonces(role,nonce,expires_at) VALUES(?,?,?) ON CONFLICT DO NOTHING').bind(role,nonce,now+120).run();
  if(inserted.meta.changes!==1) throw new HttpError(409,'REPLAY_REJECTED');
  // Bounded garbage collection; no unbounded DELETE scan per invocation.
  await db.batch([
    db.prepare('DELETE FROM request_nonces WHERE rowid IN (SELECT rowid FROM request_nonces WHERE expires_at<? LIMIT 25)').bind(now),
    db.prepare('DELETE FROM access_windows WHERE rowid IN (SELECT rowid FROM access_windows WHERE window<? LIMIT 5)').bind(window-2),
  ]);
}
