// Local built Worker + real D1 only. Optional live official TWSE requests use
// inherited managed proxy; this script never accesses a hosted Site.
import {Miniflare} from 'miniflare';
import {resolve} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import assert from 'node:assert/strict';
import {prices,institutional} from '../tests/market-product-fixtures.mjs';
import {loadTS} from '../tests/load-ts.mjs';
const live=process.argv.includes('--live-twse'),exec=promisify(execFile),{taipeiTradingCandidates}=await loadTS('lib/latest-trading-day.ts');
const today=taipeiTradingCandidates(90)[0],calls=[];let instPending=true,offline=false;
const mf=new Miniflare({modules:true,scriptPath:resolve('dist/server/index.js'),modulesRoot:resolve('dist/server'),modulesRules:[{type:'ESModule',include:['**/*.js'],fallthrough:true}],compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],d1Databases:{DB:'post-close-dataset-test'},outboundService:async req=>{
 const u=new URL(req.url);calls.push(req.url);if(offline)return new Response('source temporarily unavailable',{status:500});
 if(live){try{const {stdout}=await exec('curl',['--silent','--show-error','--fail','--max-time','12','-H','Accept: application/json',req.url],{maxBuffer:8*1024*1024});return Response.json(JSON.parse(stdout))}catch{return new Response('source unavailable under current managed network policy',{status:503})}}
 const d=(u.searchParams.get('date')||today).replaceAll('/','').replaceAll('-','');
 if(u.pathname.endsWith('MI_INDEX'))return Response.json(prices(d));
 if(u.pathname.endsWith('T86'))return Response.json(instPending&&d===today.replaceAll('-','')?{stat:'很抱歉，沒有符合條件的資料!'}:institutional(d));
 if(u.hostname.includes('tpex'))return new Response('TPEx unavailable in deterministic runtime scenario',{status:403});
 return Response.json([]);
}});
try{
 const db=await mf.getD1Database('DB');await db.exec('CREATE TABLE data_snapshots (key TEXT PRIMARY KEY,payload TEXT NOT NULL,data_date TEXT,updated_at INTEGER NOT NULL); CREATE TABLE data_snapshot_chunks (key TEXT NOT NULL,chunk_index INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY (key,chunk_index));');
 const json=async path=>{const r=await mf.dispatchFetch('http://local'+path);assert.ok(r.ok,path+' '+await r.clone().text());return r.json()};
 await db.prepare('INSERT INTO data_snapshots (key,payload,data_date,updated_at) VALUES (?,?,?,?)').bind('market-history:backfill-status:v1',JSON.stringify({nextRunAt:Date.now()+1800000}),today,Date.now()).run();
 const before=performance.now(),pending=await json('/api/market-flow?refresh=1');
 assert.equal(pending.quoteDate,today);assert.equal(pending.datasetStatus.twse.quotes.status,'COMPLETE');
 const heat=await json('/api/market-heatmap?cached=1');assert.equal(heat.dataDate,today);assert.equal(heat.marketCoverage.twse,true);assert.equal(heat.marketCoverage.tpex,false);assert.equal(heat.institutionalDate,null);
 const q=await json('/api/market-flow?cached=1&quotes=1');assert.equal(q.date,today);assert.ok(q.rows.every(r=>r.tradeDate===today));
 const leaseCount=async()=>Number((await db.prepare('SELECT COUNT(*) AS n FROM data_snapshots WHERE key=?').bind('market-refresh:lease:v1').first()).n);
 assert.equal(await leaseCount(),0);
 const partialPending=pending.datasetStatus.twse.institutional.status==='WAITING_PUBLICATION';
 if(partialPending)assert.ok(pending.date<today||pending.quoteOnly);
 let complete=null;if(!live){
  instPending=false;complete=await json('/api/market-flow?refresh=1');assert.equal(complete.date,today);assert.deepEqual(complete.marketCoverage,{twse:true,tpex:false});assert.equal(complete.datasetStatus.twse.institutional.status,'COMPLETE');
  assert.equal(await leaseCount(),0);await db.prepare('UPDATE data_snapshots SET payload=? WHERE key=?').bind(JSON.stringify({nextRunAt:Date.now()+1800000}),'market-history:backfill-status:v1').run();
  const cached=await json('/api/market-flow?cached=1');assert.equal(cached.date,today);assert.equal(cached.officialRevision,complete.officialRevision);assert.equal(await leaseCount(),0);
  await db.prepare('INSERT INTO data_snapshots (key,payload,data_date,updated_at) VALUES (?,?,NULL,?)').bind('market-refresh:lease:v1','test-owner',Date.now()+300000).run();
  const busy=await json('/api/market-flow?refresh=1');assert.equal(busy.status,'REFRESH_LOCKED');assert.ok(busy.datasetStatus.twse.quotes);await db.prepare('DELETE FROM data_snapshots WHERE key=?').bind('market-refresh:lease:v1').run();
 }
 const status=await json('/api/market-status');assert.equal(status.quoteDate,today);assert.equal(status.datasetStatus.twse.quotes.status,'COMPLETE');
 console.log(JSON.stringify({result:'PASS',runtime:'built production Worker + real local D1',source:live?'actual official TWSE network responses; TPEx inaccessible in this environment':'deterministic official report fixtures',quoteDate:heat.dataDate,completeFlowDate:pending.date||null,institutionalStatus:pending.datasetStatus.twse.institutional.status,quoteCount:heat.count,partialPending,twseCompleteIndependently:complete?true:null,latestReadback:complete?.date||q.date,leaseReleased:true,datasetStatus:status.datasetStatus,totalMs:Math.round(performance.now()-before),requests:calls.length},null,2));
}finally{await mf.dispose()}
