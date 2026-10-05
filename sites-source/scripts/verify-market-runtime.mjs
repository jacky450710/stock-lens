// Local production Worker + real SQLite/D1. Upstream reports are deterministic
// test fixtures; this script never contacts or changes a hosted Site.
import {Miniflare} from 'miniflare';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {prices,institutional,tpIds} from '../tests/market-product-fixtures.mjs';

const calls=[];
const mf=new Miniflare({modules:true,scriptPath:resolve('dist/server/index.js'),modulesRoot:resolve('dist/server'),
 modulesRules:[{type:'ESModule',include:['**/*.js'],fallthrough:true}],compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],
 d1Databases:{DB:'runtime-market-test'},bindings:{MARKET_SOURCE_PROXY_URL:'https://official-relay.example/source',MARKET_SOURCE_PROXY_ANON_KEY:'test-fixture'},
 outboundService:async req=>{
  const u=new URL(req.url);calls.push(u.toString());const d=(u.searchParams.get('date')||new Date(Date.now()+8*3600000).toISOString().slice(0,10)).replaceAll('/','').replaceAll('-','');
  if(u.hostname.includes('tpex'))return new Response('official direct connection blocked (fixture)',{status:403});
  const kind=u.searchParams.get('kind');
  if(u.pathname.endsWith('MI_INDEX'))return Response.json(prices(d));
  if(u.pathname.endsWith('T86'))return Response.json(institutional(d));
  if(u.hostname==='official-relay.example')return Response.json(kind==='tpex-prices'?prices(d,tpIds,true):kind==='tpex-institutional'?institutional(d,tpIds,true):[]);
  return Response.json([]);
 }});
try{
 const db=await mf.getD1Database('DB');
 await db.exec('CREATE TABLE data_snapshots (key TEXT PRIMARY KEY,payload TEXT NOT NULL,data_date TEXT,updated_at INTEGER NOT NULL); CREATE TABLE data_snapshot_chunks (key TEXT NOT NULL,chunk_index INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY (key,chunk_index));');
 const read=async path=>{const r=await mf.dispatchFetch('http://local'+path);assert.equal(r.status,200,path+' '+await r.clone().text());return r.json()};
 const started=performance.now();
 let data=await read('/api/market-flow?refresh=1');assert.deepEqual(data.marketCoverage,{twse:true,tpex:true});
 const summaryMs=performance.now()-started;
 const h=await read('/api/market-heatmap?refresh=1&derived=1');assert.equal(h.stocks.find(s=>s.symbol==='2330').name,'台積電');assert.equal(h.dataDate,data.date);
 const star=await read('/api/star-map');assert.ok(star.rows.length);assert.ok(star.sectorFrames.some(f=>f.sectors.length));
 for(let i=0;i<12;i++){data=await read('/api/market-flow?mode=history');if(data.historyTargetReached)break;}
 assert.equal(data.historyDays,30);assert.equal(data.historyTargetReached,true);
 for(const symbol of ['2330','6488']){
  const stock=await read('/api/institutional-anomaly?symbol='+symbol);assert.equal(stock.days.length,30);assert.equal(stock.institutionalTradingDates.length,30);assert.equal(stock.tradeDate,data.date);
 }
 const ranking=await read('/api/institutional-anomaly');assert.ok(ranking.coverage.twse>0);assert.ok(ranking.coverage.tpex>0);
 const before=calls.length;await read('/api/market-flow?cached=1');assert.equal(calls.length,before);
 console.log(JSON.stringify({result:'PASS',runtime:'production workerd + local D1',officialNetwork:'fixtures only',coverage:data.marketCoverage,date:data.date,historyDays:data.historyDays,heatmap:h.count,bubbleSectors:star.sectorFrames[0].sectors.length,ranking:ranking.coverage,summaryMs:+summaryMs.toFixed(1),requests:calls.length,cachedReadRequests:0},null,2));
}finally{await mf.dispose()}
