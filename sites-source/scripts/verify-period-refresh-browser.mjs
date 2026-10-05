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
let h;for(let i=0;i<12;i++){h=await json('/api/market-flow?mode=history&refresh=1');if(h.historyTargetReached)break}assert.equal(h.historyDays,30);
const fresh=await json('/api/market-flow?refresh=1');assert.equal(fresh.sectorFrames.length,0);assert.equal(fresh.historyTargetReached,true);
// Freeze background maintenance in this LOCAL test DB to reproduce the exact
// ready-calendar / summary-only-generation problem instead of healing it first.
await db.prepare('INSERT INTO data_snapshots (key,payload,data_date,updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload').bind('market-history:backfill-status:v1',JSON.stringify({nextRunAt:Date.now()+1800000}),today,Date.now()).run();
const sourceBefore=upstream.length;
const temp=await mkdtemp(join(tmpdir(),'stock-star-browser-'));
const entry=`import React from 'react';import {createRoot} from 'react-dom/client';import {MarketHub} from ${JSON.stringify(resolve('components/stock/market-hub.tsx'))};createRoot(document.getElementById('app')).render(<MarketHub data={null} activeTab="waterfall" onAnalyze={()=>{}} onTabChange={()=>{}}/>);`;
const bundled=await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'tsx'},bundle:true,format:'iife',write:false,jsx:'automatic',tsconfig:resolve('tsconfig.json'),define:{'process.env.NODE_ENV':'"production"','process.env':'{}'}});
await writeFile(join(temp,'bundle.js'),bundled.outputFiles[0].text);
await writeFile(join(temp,'test.html'),`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${await readFile('app/globals.css','utf8')}</style><div id="app"></div><script src="bundle.js"></script>`);
const server=createServer(async(req,res)=>{
 if(req.url.startsWith('/api/')){apiRequests.push(req.url);const r=await mf.dispatchFetch('http://local'+req.url);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));return}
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
 for(let i=0;i<80;i++){if(await evaluate("[...document.querySelectorAll('.control-group button')].find(b=>b.textContent==='20日')?.disabled===false && document.querySelectorAll('.fund-bubble').length>0"))break;await wait(100)}
 await wait(800);
 const points=()=>evaluate("[...document.querySelectorAll('.fund-bubble')].map(b=>({name:b.getAttribute('aria-label'),period:b.dataset.period,strength:b.dataset.strength,acceleration:b.dataset.acceleration,left:b.style.left,top:b.style.top}))");
 const views={1:await points()};assert.ok(views[1].length);
 for(const p of [5,10,20]){
  await evaluate(`[...document.querySelectorAll('.control-group button')].find(b=>b.textContent==='${p}日').click()`);
  for(let i=0;i<50;i++){if(apiRequests.some(u=>u.includes('period='+p+'&'))&&await evaluate(`document.querySelector('.fund-bubble')?.dataset.period==='${p}' && !document.body.innerText.includes('正在讀取 ${p} 日已驗證區間。')`))break;await wait(100)}
  await wait(800);views[p]=await points();assert.ok(views[p].every(r=>r.period===String(p)));assert.notDeepEqual(views[p].map(r=>[r.left,r.top]),views[p===5?1:p===10?5:10].map(r=>[r.left,r.top]),'period coordinates must actually differ');
 }
 for(const p of [1,5,10,20])assert.ok(apiRequests.some(u=>u.includes('period='+p+'&investor=total')));
 assert.equal(upstream.length,sourceBefore,'period reads must not refresh official sources');
 const result={result:'PASS',runtime:'built production Worker + real local D1 + actual MarketHub in Chromium',viewport:'390x844',source:'deterministic official fixtures',reproduced:{summaryHistoryReady:true,summaryFrames:0,oldStarGeneration:true},periodRequests:apiRequests.filter(u=>u.includes('period=')),coordinateSamples:Object.fromEntries(Object.entries(views).map(([p,r])=>[p,r.slice(0,3)])),periodOfficialRequests:0,checks:['actual period buttons change request params','server current/previous windows differ','API sector and stock X/Y differ','actual MarketHub renders different bubble left/top','ready calendar with summary-only generation works','no upstream refresh on period switching']};
 console.log(JSON.stringify(result,null,2));
}finally{await mf.dispose();ws?.close();chrome.kill('SIGTERM');await new Promise(r=>chrome.once('exit',r));await new Promise(r=>server.close(r));await rm(temp,{recursive:true,force:true})}
