import type {Database, D1Result} from './types';
import {HttpError} from './format';

export const LIVE_LEASE = 'id=? AND lease_token=? AND lease_until>unixepoch()';
export type Mutation = {sql:string;args:unknown[];changes?:number};
export async function ownsLease(db:Database,id:string,token:string) {
  return Boolean(await db.prepare(`SELECT id FROM jobs WHERE ${LIVE_LEASE}`).bind(id,token).first());
}
// D1 batch rolls back on any failed SQL constraint. JS-only changes checks would
// be too late to roll back publication. Time is evaluated in the database, not
// captured before a fetch/hash/await. The final fence rolls back expiry mid-batch.
export async function fencedBatch(db:Database,id:string,token:string,items:Mutation[],record?:(result:D1Result)=>unknown):Promise<D1Result[]> {
  const fence=`EXISTS(SELECT 1 FROM jobs WHERE ${LIVE_LEASE})`;
  const statements=[db.prepare(`INSERT INTO transaction_guards(slot,lease_valid,write_valid) VALUES(1,${fence},1)`).bind(id,token)];
  const indexes:number[]=[];
  for(const item of items) {
    indexes.push(statements.length);
    statements.push(db.prepare(item.sql).bind(...item.args));
    if(item.changes!==undefined) statements.push(db.prepare(`UPDATE transaction_guards SET write_valid=(changes()=?),lease_valid=${fence} WHERE slot=1`).bind(item.changes,id,token));
  }
  statements.push(db.prepare(`UPDATE transaction_guards SET lease_valid=${fence} WHERE slot=1`).bind(id,token));
  statements.push(db.prepare('DELETE FROM transaction_guards WHERE slot=1'));
  try {
    const results=await db.batch(statements);
    for(const result of results) record?.(result);
    if(results.some(r=>!r.success)) throw Error('ATOMIC_BATCH_FAILED');
    return indexes.map(i=>results[i]);
  } catch(error) {
    // A successor's checkpoint/error/status must never be changed by this worker.
    if(/lease_fence/i.test(String(error))||!await ownsLease(db,id,token)) throw new HttpError(409,'LEASE_LOST');
    if(/state_write_count/i.test(String(error))) throw new HttpError(409,'STATE_WRITE_COUNT_INVALID');
    throw error;
  }
}
