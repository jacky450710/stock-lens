// Production artifact + local real D1 + scheduled events. No hosted Site requests.
import {Miniflare} from 'miniflare';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {prices,institutional,tpIds} from '../tests/market-product-fixtures.mjs';
const calls=[];
const isToday=s=>(new URL(s).searchParams.get('date')||'').replaceAll('/','').replaceAll('-','')==='20261005';
const mf=new Miniflare({unsafeTriggerHandlers:true,modules:true,scriptPath:resolve('dist/server/index.js'),modulesRoot:resolve('dist/server'),modulesRules:[{type:'ESModule',include:['**/*.js'],fallthrough:true}],compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],d1Databases:{DB:'post-close-production-test'},outboundService:async req=>{
 const u=new URL(req.url);calls.push(u.toString());const d=(u.searchParams.get('date')||'20261005').replaceAll('/','').replaceAll('-','');
 if(u.pathname.endsWith('MI_INDEX'))return Response.json(prices(d));
 if(u.pathname.endsWith('T86'))return Response.json(institutional(d));
 if(u.pathname.endsWith('dailyQuotes'))return Response.json(prices(d,tpIds,true));
 if(u.pathname.endsWith('dailyTrade'))return Response.json(institutional(d,tpIds,true));
 return Response.json([]);
}});
try{
 const db=await mf.getD1Database('DB');await db.exec('CREATE TABLE data_snapshots (key TEXT PRIMARY KEY,payload TEXT NOT NULL,data_date TEXT,updated_at INTEGER NOT NULL); CREATE TABLE data_snapshot_chunks (key TEXT NOT NULL,chunk_index INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY (key,chunk_index));');
 const json=async path=>{const r=await mf.dispatchFetch('http://local'+path);assert.ok(r.ok,path+' '+await r.clone().text());return r.json()};
 const tick=async time=>{const r=await mf.dispatchFetch('http://local/cdn-cgi/handler/scheduled?time='+time+'&cron='+encodeURIComponent('35,45,55 5 * * 1-5'));assert.equal(r.status,200,await r.text())};
 const empty=await mf.dispatchFetch('http://local/api/market-flow?cached=1');assert.equal(empty.status,202);assert.equal(calls.length,0);
 await tick(Date.parse('2026-10-05T05:29:00Z'));assert.equal(calls.length,0);
 const start=performance.now();let time=Date.parse('2026-10-05T05:35:00Z');await tick(time);const firstTickMs=performance.now()-start;
 const market=await json('/api/market-flow?cached=1');assert.equal(market.date,'2026-10-05');assert.deepEqual(market.marketCoverage,{twse:true,tpex:true});
 const heatmap=await json('/api/market-heatmap?cached=1');assert.equal(heatmap.dataDate,market.date);assert.equal(heatmap.count,210);
 const currentOfficial=calls.filter(isToday).length;assert.equal(currentOfficial,4);
 const before=calls.length;time+=600_000;await tick(time);assert.ok(calls.slice(before).every(s=>!isToday(s)));
 let stored;
 for(let i=0;i<10;i++){
  const row=await db.prepare('SELECT payload FROM data_snapshots WHERE key=?').bind('market-refresh:close-status:v1').first();
  if(row.payload.startsWith('@chunks:')){const parts=row.payload.split(':'),key=parts.slice(1,-1).join(':');const chunks=await db.prepare('SELECT payload FROM data_snapshot_chunks WHERE key=? ORDER BY chunk_index').bind(key).all();stored=JSON.parse(chunks.results.map(r=>r.payload).join(''))}else stored=JSON.parse(row.payload);
  if(stored.historyReady)break;time+=600_000;await tick(time);
 }
 assert.equal(stored.status,'COMPLETE');assert.equal(stored.historyReady,true);
 const completeCalls=calls.length;time+=600_000;await tick(time);assert.equal(calls.length,completeCalls);
 const star=await json('/api/star-map?cached=1');assert.ok(star.sectorFrames.length);assert.equal(star.date,market.date);
 const cachedStart=performance.now();await Promise.all(Array.from({length:8},()=>json('/api/market-flow?cached=1')));const cached8Ms=performance.now()-cachedStart;assert.equal(calls.length,completeCalls);
 await db.prepare('INSERT INTO data_snapshots (key,payload,data_date,updated_at) VALUES (?,?,NULL,?)').bind('market-refresh:lease:v1','fixture-owner',Date.now()+300_000).run();
 const busy=await json('/api/market-flow?refresh=1');assert.equal(busy.refreshInProgress,true);assert.equal(busy.date,market.date);assert.equal(calls.length,completeCalls);
 console.log(JSON.stringify({result:'PASS',runtime:'built production workerd + real local D1',network:'deterministic official fixtures',checks:['pre-close zero upstream','cold D1 scheduled initialization','same-day quotes + institutional both exchanges','derived heatmap','bounded history maintenance','today never refetched once complete','all fetch stop when ready','eight cached readers zero upstream','manual refresh lock returns existing snapshot'],marketDate:market.date,coverage:market.marketCoverage,heatmap:heatmap.count,historyReady:stored.historyReady,bubbleFrames:star.sectorFrames.length,currentOfficialRequests:currentOfficial,firstTickMs:+firstTickMs.toFixed(1),eightCachedReadersMs:+cached8Ms.toFixed(1)},null,2));
}finally{await mf.dispose()}
