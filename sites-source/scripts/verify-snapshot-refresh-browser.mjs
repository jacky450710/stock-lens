// Real Chromium touch/CSS checks against the actual component, without deploying a Site.
import {build} from 'esbuild';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import {Miniflare} from 'miniflare';
import {prices,institutional,tpIds} from '../tests/market-product-fixtures.mjs';
import {loadTS} from '../tests/load-ts.mjs';
const {taipeiTradingCandidates}=await loadTS('lib/latest-trading-day.ts');
const today=taipeiTradingCandidates(90)[0],upstream=[],apiRequests=[];
const mf=new Miniflare({modules:true,scriptPath:resolve('dist/server/index.js'),modulesRoot:resolve('dist/server'),modulesRules:[{type:'ESModule',include:['**/*.js'],fallthrough:true}],compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],d1Databases:{DB:'period-production-browser'},outboundService:async req=>{
 const u=new URL(req.url),d=(u.searchParams.get('date')||today).replaceAll('/','').replaceAll('-','');upstream.push(req.url);
 if(u.pathname.endsWith('MI_INDEX'))return Response.json(prices(d));if(u.pathname.endsWith('T86'))return Response.json(institutional(d));if(u.pathname.endsWith('dailyQuotes'))return Response.json(prices(d,tpIds,true));if(u.pathname.endsWith('dailyTrade'))return Response.json(institutional(d,tpIds,true));return Response.json([]);
}});
const db=await mf.getD1Database('DB');await db.exec('CREATE TABLE data_snapshots (key TEXT PRIMARY KEY,payload TEXT NOT NULL,data_date TEXT,updated_at INTEGER NOT NULL); CREATE TABLE data_snapshot_chunks (key TEXT NOT NULL,chunk_index INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY (key,chunk_index));');
const json=async path=>{const r=await mf.dispatchFetch('http://local'+path);assert.ok(r.ok,await r.clone().text());return r.json()};
const {buildSectorSnapshots}=await loadTS('lib/sector-snapshot.ts');
const {bundle}=await import('../tests/market-product-fixtures.mjs');const {completeStarMap}=await bundle('lib/star-map-snapshot.ts');
const fresh=await json('/api/market-flow?refresh=1'),replay=taipeiTradingCandidates(3).reverse().map((date,i)=>({date,rows:fresh.rows.map(r=>({...r,tradeDate:date,priceDataDate:date,total:r.total*(i+1)}))}));
const star=completeStarMap({...fresh,replay,historyComplete:true,historyDays:3,sectorFrames:buildSectorSnapshots(replay)});
const save=async(key,data)=>{const text=JSON.stringify(data),chunks=[];for(let i=0;i<text.length;i+=16000)chunks.push(text.slice(i,i+16000));for(let i=0;i<chunks.length;i++)await db.prepare('INSERT INTO data_snapshot_chunks(key,chunk_index,payload)VALUES(?,?,?)').bind(key+':fixture',i,chunks[i]).run();await db.prepare('INSERT INTO data_snapshots(key,payload,data_date,updated_at)VALUES(?,?,?,?)ON CONFLICT(key)DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at').bind(key,'@chunks:'+key+':fixture:'+chunks.length,today,Date.now()).run()};
await save('star-map:complete:v1',star);await save('market-history:backfill-status:v1',{nextRunAt:Date.now()+1800000});
let initialDelayedCompleted=false,releaseRefresh;const refreshGate=new Promise(r=>releaseRefresh=r);
const sourceBefore=upstream.length;
const temp=await mkdtemp(join(tmpdir(),'stock-star-browser-'));
const entry=`import React from 'react';import {createRoot} from 'react-dom/client';import {MarketHub} from ${JSON.stringify(resolve('components/stock/market-hub.tsx'))};createRoot(document.getElementById('app')).render(<MarketHub data={null} activeTab="waterfall" onAnalyze={()=>{}} onTabChange={()=>{}}/>);`;
const bundled=await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'tsx'},bundle:true,format:'iife',write:false,jsx:'automatic',tsconfig:resolve('tsconfig.json'),define:{'process.env.NODE_ENV':'"production"','process.env':'{}'}});
await writeFile(join(temp,'bundle.js'),bundled.outputFiles[0].text);
await writeFile(join(temp,'test.html'),`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${await readFile('app/globals.css','utf8')}</style><div id="app"></div><script src="bundle.js"></script>`);
const server=createServer(async(req,res)=>{
 if(req.url.startsWith('/api/')){apiRequests.push(req.url);if(req.url.includes('refresh=1'))await refreshGate;else if(req.url.startsWith('/api/market-flow?')&&!req.url.includes('period=')&&!req.url.includes('mode=history')){await new Promise(r=>setTimeout(r,1500));initialDelayedCompleted=true;}const r=await mf.dispatchFetch('http://local'+req.url);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));return}
 const file=req.url==='/bundle.js'?'bundle.js':'test.html';res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':'text/html');res.end(await readFile(join(temp,file)));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const chrome=spawn('/usr/bin/chromium',['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--remote-debugging-port=0','--user-data-dir='+join(temp,'profile'),'about:blank'],{stdio:['ignore','ignore','pipe']});
let ws,seq=0,pending=new Map();
try{
 const endpoint=await new Promise((yes,no)=>{let s='';const timer=setTimeout(()=>no(Error('Chrome startup timeout')),10_000);chrome.stderr.on('data',d=>{s+=d;const m=s.match(/DevTools listening on (ws:\/\/\S+)/);if(m){clearTimeout(timer);yes(m[1])}});chrome.on('error',no)});
 const page=(await(await fetch(endpoint.replace(/^ws:/,'http:').replace(/\/devtools\/browser\/.*/, '/json/list'))).json()).find(p=>p.type==='page');
 ws=new WebSocket(page.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}});
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.method==='Runtime.exceptionThrown')console.error(JSON.stringify(m.params.exceptionDetails));});
 const cdp=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))});
 const evaluate=async expression=>{const r=await cdp('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text+' '+r.exceptionDetails.exception?.description);return r.result.value};
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await cdp('Emulation.setTouchEmulationEnabled',{enabled:true});
 await cdp('Runtime.enable');
 await cdp('Page.navigate',{url:origin});
 const navigationAt=performance.now();
 for(let i=0;i<80;i++){if(await evaluate('document.querySelectorAll(".fund-bubble").length>0'))break;await wait(50)}
 const firstBubbleMs=performance.now()-navigationAt,bubbleCount=await evaluate('document.querySelectorAll(".fund-bubble").length');assert.ok(bubbleCount>0);assert.equal(initialDelayedCompleted,false,'ready snapshot must render before delayed summary');
 for(let i=0;i<100;i++){if(initialDelayedCompleted&&await evaluate('[...document.querySelectorAll("button")].some(b=>b.textContent.includes("強制重新整理")&&!b.disabled)'))break;await wait(50)}
 await evaluate('[...document.querySelectorAll("button")].find(b=>b.textContent.includes("強制重新整理")).click()');
 for(let i=0;i<40;i++){if(apiRequests.some(u=>u.includes('refresh=1')))break;await wait(50)}
 assert.ok(apiRequests.some(u=>u.includes('refresh=1')));assert.equal(await evaluate('document.querySelectorAll(".fund-bubble").length'),bubbleCount,'snapshot retained while upstream refresh is blocked');
 releaseRefresh();await wait(800);assert.ok(await evaluate('document.querySelectorAll(".fund-bubble").length>0'));
 console.log(JSON.stringify({result:'PASS',runtime:'actual MarketHub in Chromium + production Worker + local D1',viewport:'390x844',fixture:'three-day verified-shaped official fixture history; summary intentionally delayed 1500ms',firstBubbleMs:Number(firstBubbleMs.toFixed(1)),snapshotRenderedBeforeSummary:true,bubblesRetainedDuringBlockedRefresh:true,bubbleCount,apiRequests},null,2));
}finally{await mf.dispose();ws?.close();chrome.kill('SIGTERM');await new Promise(r=>chrome.once('exit',r));await new Promise(r=>server.close(r));await rm(temp,{recursive:true,force:true})}
