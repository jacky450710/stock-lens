/** Node-only test adapter. Not imported by any app/Worker route; no D1 implementation. */
import {DatabaseSync} from 'node:sqlite';
import {Denied} from './protocol';
const queues=new WeakMap<DatabaseSync,{tail:Promise<unknown>;pending:number}>();
export class LocalStore{
 constructor(readonly db:DatabaseSync){
  db.exec(`CREATE TABLE IF NOT EXISTS phase3_sessions(token_hash TEXT PRIMARY KEY,client TEXT NOT NULL,member_id TEXT NOT NULL,expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS phase3_nonces(client TEXT NOT NULL,nonce TEXT NOT NULL,expires_at INTEGER NOT NULL,PRIMARY KEY(client,nonce));
CREATE TABLE IF NOT EXISTS phase3_receipts(client TEXT NOT NULL,operation TEXT NOT NULL,fingerprint TEXT NOT NULL,ciphertext TEXT NOT NULL,expires_at INTEGER NOT NULL,PRIMARY KEY(client,operation));`);
  if(!queues.has(db))queues.set(db,{tail:Promise.resolve(),pending:0});
 }
 async transaction<T>(run:()=>Promise<T>):Promise<T>{const q=queues.get(this.db)!;if(q.pending>=32)throw new Denied('AUTHORITY_BUSY',503);q.pending++;const job=q.tail.then(async()=>{let began=false;try{this.db.exec('BEGIN IMMEDIATE');began=true;const result=await run();this.db.exec('COMMIT');began=false;return result}catch(error){if(began)this.db.exec('ROLLBACK');throw error}finally{q.pending--}});q.tail=job.catch(()=>{});return job;}
 nonceUsed(client:string,nonce:string,now:number){return !!this.db.prepare('SELECT 1 FROM phase3_nonces WHERE client=? AND nonce=? AND expires_at>?').get(client,nonce,now)}
 claimNonce(client:string,nonce:string,now:number){this.db.prepare('DELETE FROM phase3_nonces WHERE expires_at<=?').run(now);if(Number((this.db.prepare('SELECT COUNT(*) n FROM phase3_nonces').get() as {n:number}).n)>=5000)throw new Denied('NONCE_CAPACITY',503);this.db.prepare('INSERT INTO phase3_nonces VALUES(?,?,?)').run(client,nonce,now+60_000)}
 receipt(client:string,operation:string,now:number){return this.db.prepare('SELECT * FROM phase3_receipts WHERE client=? AND operation=? AND expires_at>?').get(client,operation,now) as {fingerprint:string;ciphertext:string}|undefined}
 saveReceipt(client:string,operation:string,fingerprint:string,ciphertext:string,now:number){this.db.prepare('DELETE FROM phase3_receipts WHERE expires_at<=?').run(now);if(Number((this.db.prepare('SELECT COUNT(*) n FROM phase3_receipts').get() as {n:number}).n)>=5000)throw new Denied('RECEIPT_CAPACITY',503);this.db.prepare('INSERT INTO phase3_receipts VALUES(?,?,?,?,?)').run(client,operation,fingerprint,ciphertext,now+300_000)}
 session(hash:string,client:string,now:number){return this.db.prepare('SELECT member_id FROM phase3_sessions WHERE token_hash=? AND client=? AND expires_at>?').get(hash,client,now) as {member_id:string}|undefined}
 addSession(hash:string,client:string,member:string,now:number){this.db.prepare('DELETE FROM phase3_sessions WHERE expires_at<=?').run(now);if(Number((this.db.prepare('SELECT COUNT(*) n FROM phase3_sessions').get() as {n:number}).n)>=5000)throw new Denied('SESSION_CAPACITY',503);this.db.prepare('INSERT INTO phase3_sessions VALUES(?,?,?,?)').run(hash,client,member,now+1800_000)}
 removeSession(hash:string,client:string){this.db.prepare('DELETE FROM phase3_sessions WHERE token_hash=? AND client=?').run(hash,client)}
}
