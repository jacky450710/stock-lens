import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {Miniflare} from 'miniflare';
import {resolve} from 'node:path';
test('real D1 atomic lock: two isolates, renewal, expired recovery and owner-safe release',async()=>{
 const entry=`import {acquireMarketRefreshLock} from ${JSON.stringify(resolve('lib/market-refresh-lock.ts'))};
 const leases=new Map();export default {async fetch(req){const p=new URL(req.url).searchParams;const action=p.get('action');if(action==='acquire'){const l=await acquireMarketRefreshLock();if(!l)return Response.json({locked:true},{status:409});leases.set(l.owner,l);return Response.json({owner:l.owner})}const l=leases.get(p.get('owner'));if(action==='renew')return Response.json({renewed:await l.renew()});await l.release();return Response.json({released:true})}};`;
 const {outputFiles}=await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'ts'},bundle:true,write:false,format:'esm',platform:'neutral',external:['cloudflare:workers']});
 const mf=new Miniflare({workers:['a','b'].map(name=>({name,modules:true,script:outputFiles[0].text,compatibilityDate:'2026-05-15',d1Databases:{DB:'shared-lock-test'}}))});
 try{
  const db=await mf.getD1Database('DB','a');await db.exec('CREATE TABLE data_snapshots (key TEXT PRIMARY KEY,payload TEXT NOT NULL,data_date TEXT,updated_at INTEGER NOT NULL);');
  const a=await mf.getWorker('a'),b=await mf.getWorker('b');
  const [ra,rb]=await Promise.all([a.fetch('http://local/?action=acquire'),b.fetch('http://local/?action=acquire')]);assert.deepEqual([ra.status,rb.status].sort(),[200,409]);
  const winner=ra.status===200?a:b,loser=ra.status===200?b:a,owner=(await(ra.status===200?ra:rb).json()).owner;
  assert.equal((await(await winner.fetch('http://local/?action=renew&owner='+owner)).json()).renewed,true);
  await db.prepare('UPDATE data_snapshots SET updated_at=0 WHERE key=?').bind('market-refresh:lease:v1').run();
  const recovered=await loser.fetch('http://local/?action=acquire');assert.equal(recovered.status,200);const newOwner=(await recovered.json()).owner;
  await winner.fetch('http://local/?action=release&owner='+owner);
  assert.equal((await db.prepare('SELECT payload FROM data_snapshots WHERE key=?').bind('market-refresh:lease:v1').first()).payload,newOwner);
  await loser.fetch('http://local/?action=release&owner='+newOwner);assert.equal(await db.prepare('SELECT payload FROM data_snapshots WHERE key=?').bind('market-refresh:lease:v1').first(),null);
 }finally{await mf.dispose()}
});
