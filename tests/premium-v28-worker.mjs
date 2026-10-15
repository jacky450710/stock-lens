import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {Miniflare} from 'miniflare';
import {loadRuntime} from './v2-runtime.mjs';
const mode=process.env.TEST_VARIANT||'unlocked',base='http://localhost',results=[];let outage=false;
const date='2026-10-07',timestamps=Array.from({length:54},(_,n)=>(Date.parse(date+'T09:00:00+08:00')+n*300000)/1000),q={open:timestamps.map((_,n)=>100+n),high:timestamps.map((_,n)=>102+n),low:timestamps.map((_,n)=>99+n),close:timestamps.map((_,n)=>101+n),volume:timestamps.map((_,n)=>1000+n)};
const mf=new Miniflare({modules:true,modulesRules:[{type:'ESModule',include:['**/*.js'],fallthrough:true}],scriptPath:resolve('dist/server/index.js'),modulesRoot:resolve('dist/server'),compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],d1Databases:{DB:'premium-intraday-qa-'+mode},bindings:{STOCK_LENS_MODE:mode},assets:{directory:resolve('dist/client'),binding:'ASSETS',routerConfig:{has_user_worker:true}},outboundService:async request=>{if(outage)return new Response('explicit local source outage',{status:503});const symbol=new URL(request.url).pathname.split('/').at(-1);return Response.json({chart:{result:[{meta:{symbol,currency:'TWD',exchangeTimezoneName:'Asia/Taipei',dataGranularity:'5m'},timestamp:timestamps,indicators:{quote:[q]}}]}});}});
try{
 const db=await mf.getD1Database('DB');for(const f of readdirSync('drizzle-v2').filter(f=>f.endsWith('.sql')).sort())for(const sql of readFileSync('drizzle-v2/'+f,'utf8').split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(sql).run();
 let headers={};if(mode==='locked'){
  assert.equal((await mf.dispatchFetch(base+'/api/intraday?id=2330')).status,401);results.push('Locked sixty-minute API keeps server-side membership guard');
  const r=await mf.dispatchFetch(base+'/api/member',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({action:'signup',email:'intraday-qa@example.test',password:'local test secret 123',passwordConfirm:'local test secret 123'})});assert.equal(r.status,200);headers={Cookie:r.headers.get('set-cookie').split(';')[0]};
 }
 const beforeQuota=mode==='locked'?await(await mf.dispatchFetch(base+'/api/member',{headers})).json():null;
 const response=await mf.dispatchFetch(base+'/api/intraday?id=2330',{headers});assert.equal(response.status,200);const data=await response.json();assert.equal(data.bars.length,5);assert.equal(data.bars[0].inputCount,12);assert.equal(data.bars[4].inputCount,6);assert.equal(data.bars[4].endTime,'2026-10-07T05:30:00.000Z');assert.equal(data.bars[0].volume,12066);results.push('actual production Worker route aggregates fine intraday fixture, including last short bucket');
 globalThis.__v2env={DB:db,STOCK_LENS_MODE:mode};const s=await loadRuntime('lib/server-snapshot.ts');const saved=await s.readSnapshot('intraday60:2330');assert.equal(saved.data.bars[0].volume,12066);assert.equal(saved.data.bars.length,5);results.push('real local D1 staged write / chunk readback');
 const cached=await(await mf.dispatchFetch(base+'/api/intraday?id=2330',{headers})).json();assert.equal(cached.cacheStatus,'snapshot');assert.equal(cached.bars.length,5);results.push('trusted D1 cache-first response');
 const old=saved.generation;await assert.rejects(s.writeSnapshot('intraday60:2330',{...saved.data,bars:[{...saved.data.bars[0],volume:-1}]},date));assert.equal((await s.readSnapshot('intraday60:2330')).generation,old);results.push('invalid intraday generation cannot replace trusted publication');
 outage=true;const fallback=await(await mf.dispatchFetch(base+'/api/intraday?id=2330&refresh=1',{headers})).json();assert.equal(fallback.refreshFailed,true);assert.equal(fallback.stale,true);assert.equal(fallback.bars.length,5);results.push('source failure retains trusted sixty-minute snapshot with stale marker');
 const missing=await mf.dispatchFetch(base+'/api/intraday?id=2303',{headers});assert.equal(missing.status,503);assert.equal((await missing.json()).bars.length,0);results.push('missing intraday never substitutes daily candles');
 assert.equal((await db.prepare("SELECT COUNT(*) n FROM data_snapshots WHERE key='intraday60:2330'").first()).n,1);results.push('D1 snapshot key is idempotent');
 if(mode==='locked'){const after=await(await mf.dispatchFetch(base+'/api/member',{headers})).json();assert.equal(after.member.remaining,beforeQuota.member.remaining);assert.equal(after.member.remaining,5);results.push('multiple detailed chart GETs consume no trial quota');}
 writeFileSync('/workspace/work/premium-v28/worker-'+mode+'.json',JSON.stringify({mode,count:results.length,results,productionRuntime:false,conditions:'Production Worker build + real local D1 binding; synthetic provider fixture only, no production write'},null,2));console.log(JSON.stringify({mode,count:results.length,results}));
}finally{await mf.dispose();}
