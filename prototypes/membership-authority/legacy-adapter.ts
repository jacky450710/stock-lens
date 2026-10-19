/** Injected read-only credential preflight around the unchanged membership engine.
 * It never accepts a principal/role from a browser and never provisions an Admin.
 * Only a successful preflight may call the original login's audited writes.
 */
import {Denied,equal} from './protocol';
import type {Members} from './authority';
type Lookup={prepare:(sql:string)=>{bind:(email:string)=>{first:()=>Promise<any>}}};
export function legacyAdapter(db:Lookup,engine:Omit<Members,'verifyLogin'>&{passwordHash:(password:string,salt:string)=>Promise<string>}):Members{
 return {...engine,async verifyLogin(email:string,password:string){
  const row=await db.prepare('SELECT id,password_hash,salt FROM email_accounts WHERE email=?').bind(email.trim().toLowerCase()).first();
  const hash=await engine.passwordHash(password,row?.salt||'unknown');
  if(!row||!equal(hash,row.password_hash))throw new Denied('MEMBER_AUTH_FAILED',401);
  return engine.readMember(row.id);
 }};
}
