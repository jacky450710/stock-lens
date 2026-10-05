import {env} from 'cloudflare:workers';
const KEY='market-refresh:lease:v1';
const LEASE_MS=300_000;
// One atomic D1 compare-and-set covers every isolate, manual and scheduled refresh.
export async function acquireMarketRefreshLock(now=Date.now(),key=KEY) {
 const db=(env as any).DB as D1Database|undefined;
 if(!db)throw Error('MARKET_REFRESH_DB_UNAVAILABLE');
 const owner=crypto.randomUUID();
 const result=await db.prepare('INSERT INTO data_snapshots (key,payload,data_date,updated_at) VALUES (?,?,NULL,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at WHERE data_snapshots.updated_at <= ?').bind(key,owner,now+LEASE_MS,now).run();
 if(!result.meta?.changes)return null;
 return {owner,async renew(){const r=await db.prepare('UPDATE data_snapshots SET updated_at=? WHERE key=? AND payload=?').bind(Date.now()+LEASE_MS,key,owner).run();return !!r.meta?.changes},async release(){await db.prepare('DELETE FROM data_snapshots WHERE key=? AND payload=?').bind(key,owner).run()}};
}
