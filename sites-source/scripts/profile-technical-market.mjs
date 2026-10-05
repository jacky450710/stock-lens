// Repeatable local production Worker/D1 benchmark; fixture latency is explicit.
import {Miniflare} from 'miniflare';import {resolve} from 'node:path';import assert from 'node:assert/strict';
import {bundle,prices,institutional} from '../tests/market-product-fixtures.mjs';import {loadTS} from '../tests/load-ts.mjs';
const baseline=process.argv.includes('--baseline');
const {taipeiTradingCandidates}=await loadTS('lib/latest-trading-day.ts'),{buildSectorSnapshots}=await loadTS('lib/sector-snapshot.ts'),{completeStarMap}=await bundle('lib/star-map-snapshot.ts');
const date=taipeiTradingCandidates(10)[0],day=date.replaceAll('-',''),tw=['2330',...Array.from({length:1199},(_,i)=>String(2400+i))],tp=['6488',...Array.from({length:799},(_,i)=>String(6500+i))];
const upstream=[];let correction=0;
const mf=new Miniflare({modules:true,scriptPath:resolve('dist/server/index.js'),modulesRoot:resolve('dist/server'),modulesRules:[{type:'ESModule',include:['**/*.js'],fallthrough:true}],compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],d1Databases:{DB:'technical-profile'},outboundService:async req=>{
 const u=new URL(req.url),d=(u.searchParams.get('date')||day).replaceAll('/','');upstream.push(req.url);await new Promise(r=>setTimeout(r,80));
 if(u.pathname.endsWith('MI_INDEX')){const p=prices(d,tw);p.tables[0].data[0][2]=String(Number(p.tables[0].data[0][2])+correction);return Response.json(p)}
 if(u.pathname.endsWith('T86'))return Response.json(institutional(d,tw));
 if(u.pathname.endsWith('dailyQuotes'))return Response.json(prices(d,tp,true));if(u.pathname.endsWith('dailyTrade'))return Response.json(institutional(d,tp,true));return Response.json([]);
}});
try{
 const db=await mf.getD1Database('DB');await db.exec('CREATE TABLE data_snapshots (key TEXT PRIMARY KEY,payload TEXT NOT NULL,data_date TEXT,updated_at INTEGER NOT NULL); CREATE TABLE data_snapshot_chunks (key TEXT NOT NULL,chunk_index INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(key,chunk_index));');
 const seed=async(key,data)=>{const s=JSON.stringify(data),chunks=[];for(let i=0;i<s.length;i+=16000)chunks.push(s.slice(i,i+16000));const c=key+':fixture';for(let i=0;i<chunks.length;i++)await db.prepare('INSERT INTO data_snapshot_chunks(key,chunk_index,payload)VALUES(?,?,?)').bind(c,i,chunks[i]).run();await db.prepare('INSERT INTO data_snapshots(key,payload,data_date,updated_at)VALUES(?,?,?,?) ON CONFLICT(key)DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at').bind(key,'@chunks:'+c+':'+chunks.length,date,Date.now()).run()};
 const measure=async path=>{const start=performance.now(),r=await mf.dispatchFetch('http://local'+path),j=r.ok?await r.json():null;assert.ok(r.ok,'Worker HTTP '+r.status);return {ms:performance.now()-start,body:j,serverTiming:r.headers.get('Server-Timing')}};
 const cold=await measure('/api/market-flow?refresh=1');assert.equal(cold.body.count,2000);
 const replay=taipeiTradingCandidates(3).reverse().map((d,i)=>({date:d,rows:cold.body.rows.map(r=>({...r,tradeDate:d,priceDataDate:d,total:r.total*(i+1)}))}));
 const history={...cold.body,replay,historyComplete:true,historyDays:3,sectorFrames:buildSectorSnapshots(replay)};await seed('star-map:complete:v1',completeStarMap(history));
 await seed('market-history:backfill-status:v1',{nextRunAt:Date.now()+1800000});
 const warm=[],reads=[],chunkCounts=[];const count=async()=>Number((await db.prepare('SELECT COUNT(*) n FROM data_snapshot_chunks').first()).n);
 for(let i=0;i<3;i++){const n=await count(),v=await measure('/api/market-flow?refresh=1');warm.push(v.ms);chunkCounts.push((await count())-n);assert.equal(v.body.date,date)}
 const beforeRead=upstream.length;for(let i=0;i<3;i++){const v=await measure('/api/star-map?cached=1');reads.push(v.ms);assert.equal(v.body.rows.length,2000)}assert.equal(upstream.length,beforeRead);
 correction=1;const fixed=await measure('/api/market-flow?refresh=1');assert.equal(fixed.body.rows.find(r=>r.id==='2330').close,cold.body.rows.find(r=>r.id==='2330').close+1);
 const firstCalls=upstream.length;let completed=false;const a=measure('/api/market-flow?refresh=1').then(v=>{completed=true;return v}),b=measure('/api/market-flow?refresh=1');const snap=await measure('/api/market-flow?cached=1');const readWhileUpdating=!completed;const concurrent=await Promise.allSettled([a,b]);const dedupSucceeded=concurrent.every(v=>v.status==='fulfilled');if(!baseline)assert.ok(dedupSucceeded);assert.equal(upstream.length-firstCalls,4);assert.equal(snap.body.rows.length,2000);assert.ok(readWhileUpdating);
 const mean=a=>Number((a.reduce((p,x)=>p+x,0)/a.length/1000).toFixed(3));console.log(JSON.stringify({result:baseline?'BASELINE':'PASS',concurrent_dedup:dedupSucceeded?'PASS':'FAIL (Cloudflare cross-request Response stream)',environment:'local built production Worker + real local D1',source:'deterministic 2000-security official response fixtures; 80ms upstream latency per call; NOT production timings',cold_refresh_seconds:Number((cold.ms/1000).toFixed(3)),warm_refresh_seconds:mean(warm),snapshot_read_seconds:mean(reads),warm_ms:warm,snapshot_read_ms:reads,warm_added_chunks:chunkCounts,cold_server_timing:cold.serverTiming,correction_applied:true,concurrent_upstream_requests:4,snapshot_read_while_refreshing:true,total_upstream_requests:upstream.length},null,2));
}finally{await mf.dispose()}
