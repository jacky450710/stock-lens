// Built Worker + real local D1. Never contacts or changes a hosted Site.
// --live-twse uses official network reports through the configured system proxy.
import {Miniflare} from 'miniflare';
import {resolve,join} from 'node:path';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {prices,institutional,tpIds} from '../tests/market-product-fixtures.mjs';
import {loadTS} from '../tests/load-ts.mjs';
const live=process.argv.includes('--live-twse'),calls=[],exec=promisify(execFile),network=[];
const cache='/tmp/stock-history-official-cache';if(live)await mkdir(cache,{recursive:true});
const mf=new Miniflare({unsafeTriggerHandlers:true,modules:true,scriptPath:resolve('dist/server/index.js'),modulesRoot:resolve('dist/server'),modulesRules:[{type:'ESModule',include:['**/*.js'],fallthrough:true}],compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],d1Databases:{DB:'history-local-verification'},outboundService:async req=>{
 const u=new URL(req.url);calls.push(u.toString());
 if(live){
  const file=join(cache,createHash('sha256').update(req.url).digest('hex')+'.json');
  try{return Response.json(JSON.parse(await readFile(file,'utf8')))}catch{}
  const started=performance.now();
  try{
   const {stdout}=await exec('curl',['--silent','--show-error','--fail','--max-time','12','-H','Accept: application/json','-H','User-Agent: Mozilla/5.0','-H','Referer: '+u.origin+'/',req.url],{maxBuffer:10*1024*1024});
   const j=JSON.parse(stdout);await writeFile(file,JSON.stringify(j));network.push({host:u.hostname,path:u.pathname,ms:Math.round(performance.now()-started),ok:true});return Response.json(j);
  }catch(e){network.push({host:u.hostname,path:u.pathname,ms:Math.round(performance.now()-started),ok:false,error:String(e.stderr||e.message).slice(0,140)});return new Response('Official request unavailable in verification environment',{status:503})}
 }
 const d=(u.searchParams.get('date')||'20261002').replaceAll('/','').replaceAll('-','');
 if(u.pathname.endsWith('MI_INDEX'))return Response.json(prices(d));
 if(u.pathname.endsWith('T86'))return Response.json(institutional(d));
 if(u.pathname.endsWith('dailyQuotes'))return Response.json(prices(d,tpIds,true));
 if(u.pathname.endsWith('dailyTrade'))return Response.json(institutional(d,tpIds,true));
 return Response.json([]);
}});
try{
 const db=await mf.getD1Database('DB');await db.exec('CREATE TABLE data_snapshots (key TEXT PRIMARY KEY,payload TEXT NOT NULL,data_date TEXT,updated_at INTEGER NOT NULL); CREATE TABLE data_snapshot_chunks (key TEXT NOT NULL,chunk_index INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY (key,chunk_index));');
 const stateKey='market-history:backfill-status:v1';
 const stored=async key=>{const row=await db.prepare('SELECT payload FROM data_snapshots WHERE key=?').bind(key).first();if(!row)return null;if(!row.payload.startsWith('@chunks:'))return JSON.parse(row.payload);const parts=row.payload.split(':'),key2=parts.slice(1,-1).join(':');const chunks=await db.prepare('SELECT payload FROM data_snapshot_chunks WHERE key=? ORDER BY chunk_index').bind(key2).all();return JSON.parse(chunks.results.map(r=>r.payload).join(''))};
 const json=async path=>{const r=await mf.dispatchFetch('http://local'+path);assert.ok(r.ok,path+' '+await r.clone().text());return r.json()};
 const due=async()=>{const s=await stored(stateKey);if(s)await db.prepare('UPDATE data_snapshots SET payload=? WHERE key=?').bind(JSON.stringify({...s,nextRunAt:0}),stateKey).run()};
 const tick=async()=>{const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10);const r=await mf.dispatchFetch('http://local/cdn-cgi/handler/scheduled?time='+Date.parse(today+'T05:00:00Z'));assert.equal(r.status,200,await r.text())};
 const before=(await db.prepare("SELECT COUNT(*) AS n FROM data_snapshots WHERE key LIKE 'market-session:official-v1:%'").first()).n;assert.equal(before,0);
 const coldStart=performance.now(),cold=await mf.dispatchFetch('http://local/api/market-flow?cached=1');
 assert.equal(cold.status,202);const coldReadMs=+(performance.now()-coldStart).toFixed(1);
 // The HTTP read has already returned; await only the local test's background
 // completion to inspect its checkpoint before advancing the next due interval.
 for(let i=0;i<150;i++){const s=await stored(stateKey);if(s&&s.status!=='RUNNING')break;await new Promise(r=>setTimeout(r,100))}
 const started=performance.now(),milestones={};let status;
 for(let i=0;i<24;i++){
  await due();await tick();status=await stored(stateKey);
  const c=status?.counts?.twse||0;for(const n of [5,10,20,30])if(c>=n&&!milestones[n])milestones[n]={batch:i+1,twse:c,tpex:status.counts.tpex};
  console.error('history progress',JSON.stringify({batch:i+1,status:status?.status,counts:status?.counts}));
  if(c>=30&&(!live?status.counts.tpex>=30:true))break;
 }
 assert.equal(status.counts.twse,30,JSON.stringify(status));if(!live)assert.equal(status.counts.tpex,30);
 const totalMs=Math.round(performance.now()-started),data=await json('/api/market-flow?cached=1');
 const star=await json('/api/star-map?cached=1');assert.ok(star.sectorFrames.every(f=>f.byMarket));assert.equal(star.historyDays,30);
 const tw=await json('/api/institutional-anomaly?symbol=2330');assert.equal(tw.days.length,30);assert.equal(tw.institutionalTradingDates.length,30);
 let tp=null;if(!live){tp=await json('/api/institutional-anomaly?symbol=6488');assert.equal(tp.days.length,30)}
 const ranking=await json('/api/institutional-anomaly');assert.ok(ranking.coverage.twse>0);
 const {aggregateFundPeriod}=await loadTS('lib/fund-flow-period.ts'),{bubbleAxisScale,bubbleCoordinates}=await loadTS('lib/bubble-layout.ts');
 const periods={};for(const p of [1,5,10,20]){const rows=aggregateFundPeriod(star.sectorFrames,star.date,p,'total',star.historyTradingDates),xs=bubbleAxisScale(rows.map(r=>r.strength)),ys=bubbleAxisScale(rows.map(r=>r.acceleration??0));const coords=rows.map(r=>bubbleCoordinates(r.strength,r.acceleration??0,xs,ys,r.acceleration!==null,false));assert.ok(coords.every(c=>Number.isFinite(c.x)&&Number.isFinite(c.y)));if(live)assert.ok(new Set(coords.map(c=>c.y)).size>1);periods[p]={sectors:rows.length,uniqueY:new Set(coords.map(c=>c.y)).size,quadrants:[...new Set(rows.map(r=>r.strength>=0?(r.acceleration>=0?'加速流入':'流入放緩'):(r.acceleration<0?'加速流出':'流出放緩')))]}}
 const successful=await db.prepare("SELECT key,updated_at FROM data_snapshots WHERE key LIKE 'market-session:official-v1:%' ORDER BY key").all();
 const requestCount=calls.length,readStart=performance.now();await Promise.all(Array.from({length:8},()=>json('/api/market-flow?cached=1')));const eightCachedReadersMs=+(performance.now()-readStart).toFixed(1);assert.equal(calls.length,requestCount);
 await due();await tick();assert.equal(calls.length,requestCount);assert.deepEqual((await db.prepare("SELECT key,updated_at FROM data_snapshots WHERE key LIKE 'market-session:official-v1:%' ORDER BY key").all()).results,successful.results);
 const dates=star.historyTradingDates.twse;console.log(JSON.stringify({result:'PASS',runtime:'built production Worker + real local D1',network:live?'Official TWSE reports fetched this session and cached for repeatability; TPEx denied by environment policy':'deterministic official fixtures, both exchanges',originalLocalD1Days:before,coldReadMs,counts:status.counts,storedSessions:successful.results.length,milestones,date:data.date,historyRange:{first:dates[0],last:dates.at(-1)},stock2330Days:tw.days.length,stock6488Days:tp?.days.length??null,rankingCoverage:ranking.coverage,periods,totalBackfillMs:totalMs,eightCachedReadersMs,cachedOfficialRequests:0,rerunOfficialRequests:0,duplicateWrites:0,upstreamRequests:requestCount,networkRequests:network},null,2));
}finally{await mf.dispose()}
