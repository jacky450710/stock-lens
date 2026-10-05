// Actual stock page + built local Worker + real local D1. No hosted Site access.
import {build} from 'esbuild';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';import {createServer} from 'node:http';
import assert from 'node:assert/strict';import {Miniflare} from 'miniflare';
import {loadTS} from '../tests/load-ts.mjs';
const {chartView}=await loadTS('lib/chart-view.ts');
const f=JSON.parse(await readFile('tests/fixtures/adjusted-k/2330.json','utf8'));
let generation=0,providerRecovered=false;const calls=[],apiRequests=[];
const stock=()=>({...f,id:'2330',name:'台積電',market:'上市',source:'TWSE STOCK_DAY',bars:f.bars,analysis:chartView(f.bars,'2330','day','raw').analysis,rawPriceBasis:'native',fetchedAt:'2026-10-05T09:00:0'+generation+'Z',priceDataDate:f.bars.at(-1).date,news:[],newsStatuses:[],revenue:[],warnings:[],secondaryPending:false});
const mf=new Miniflare({modules:true,scriptPath:resolve('dist/server/index.js'),modulesRoot:resolve('dist/server'),modulesRules:[{type:'ESModule',include:['**/*.js'],fallthrough:true}],compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],d1Databases:{DB:'adjusted-k-browser'},outboundService:async req=>{
 const dataset=new URL(req.url).searchParams.get('dataset');calls.push(dataset);
 if(!providerRecovered)return Response.json({error:'all adjustment providers unavailable'},{status:503});
 if(dataset==='TaiwanStockPriceAdj'||!dataset)return Response.json({error:'fixture adjustment provider unavailable'},{status:503});
 const rows=f.bars.map(b=>({stock_id:'2330',date:b.date,open:b.open,max:b.high,min:b.low,close:b.close,Trading_Volume:b.volume,Trading_money:b.turnoverValue}));
 return Response.json({status:200,data:dataset==='TaiwanStockPrice'?rows:dataset===f.dataset?f.events:[]});
}});
const db=await mf.getD1Database('DB');await db.exec('CREATE TABLE data_snapshots (key TEXT PRIMARY KEY,payload TEXT NOT NULL,data_date TEXT,updated_at INTEGER NOT NULL); CREATE TABLE data_snapshot_chunks (key TEXT NOT NULL,chunk_index INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY (key,chunk_index));');
const save=async()=>db.prepare('INSERT INTO data_snapshots (key,payload,data_date,updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at').bind('stock:2330',JSON.stringify(stock()),f.bars.at(-1).date,Date.now()).run();await save();
const temp=await mkdtemp(join(tmpdir(),'stock-adjusted-k-'));
const entry=`import React from 'react';import {createRoot} from 'react-dom/client';import Home from ${JSON.stringify(resolve('app/page.tsx'))};createRoot(document.getElementById('app')).render(<Home/>);`;
const bundled=await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'tsx'},bundle:true,format:'iife',write:false,loader:{'.css':'empty'},jsx:'automatic',tsconfig:resolve('tsconfig.json'),define:{'process.env.NODE_ENV':'"production"','process.env':'{}'},plugins:[{name:'exclude-unrelated-market-ui',setup(b){b.onResolve({filter:/components\/stock\/market-hub$/},()=>({path:'market',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export function MarketHub(){return null}',loader:'js'}));}}]});
await writeFile(join(temp,'bundle.js'),bundled.outputFiles[0].text);await writeFile(join(temp,'test.html'),`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${await readFile('app/globals.css','utf8')}</style><div id="app"></div><script src="bundle.js"></script>`);
const server=createServer(async(req,res)=>{
 if(req.url.startsWith('/api/')){
  apiRequests.push(req.url);let r;
  const u=new URL(req.url,'http://local');
  if(u.pathname==='/api/stock'&&req.method==='POST'){if(u.searchParams.get('refresh')==='1'){generation++;f.bars.at(-1).close+=.5;f.bars.at(-1).high=Math.max(f.bars.at(-1).high,f.bars.at(-1).close);await save()}r=Response.json(stock())}
  else if(u.pathname==='/api/stock'&&u.searchParams.get('history')==='1')r=await mf.dispatchFetch('http://local'+req.url);
  else r=Response.json({error:'out of focused K-line test'},{status:503});
  res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));return;
 }
 const file=req.url==='/bundle.js'?'bundle.js':'test.html';res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':'text/html');res.end(await readFile(join(temp,file)));
});await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const chrome=spawn('/usr/bin/chromium',['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--remote-debugging-port=0','--user-data-dir='+join(temp,'profile'),'about:blank'],{stdio:['ignore','ignore','pipe']});let ws,seq=0,pending=new Map();
try{
 const endpoint=await new Promise((yes,no)=>{let s='';const timer=setTimeout(()=>no(Error('Chrome startup timeout')),10_000);chrome.stderr.on('data',d=>{s+=d;const m=s.match(/DevTools listening on (ws:\/\/\S+)/);if(m){clearTimeout(timer);yes(m[1])}});chrome.on('error',no)});
 const page=(await(await fetch(endpoint.replace(/^ws:/,'http:').replace(/\/devtools\/browser\/.*/, '/json/list'))).json()).find(p=>p.type==='page');
 ws=new WebSocket(page.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}});
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.method==='Runtime.exceptionThrown')console.error(JSON.stringify(m.params.exceptionDetails));});
 const cdp=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))});
 const evaluate=async expression=>{const r=await cdp('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text+' '+r.exceptionDetails.exception?.description);return r.result.value};
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await cdp('Runtime.enable');await cdp('Page.navigate',{url:origin});
 const until=async(expression)=>{for(let i=0;i<80;i++){if(await evaluate('Boolean('+expression+')'))return;await wait(100)}throw Error('UI timeout: '+expression)};
 await until('document.querySelector(".quick button")');await evaluate('[...document.querySelectorAll(".quick button")].find(b=>b.textContent==="2330").click()');await until('document.querySelector("svg.candles")');
 const touchFirst=async()=>{await evaluate(`document.querySelector('svg.candles rect[fill="transparent"]').parentElement.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true,pointerType:"touch"}))`);await wait(60);return evaluate('document.querySelector(".ohlc").innerText')};
 const raw=await touchFirst();const rawSVG=await evaluate('document.querySelector("svg.candles").innerHTML');
 await evaluate(`document.querySelector('[aria-label="價格模式"] button:nth-child(2)').click()`);
 await until('document.body.innerText.includes("還原 K 暫時無法取得，目前技術指標使用一般 K") && [...document.querySelectorAll("button")].some(b=>b.textContent==="重試")');
 assert.ok((await evaluate('document.querySelector("svg.candles").getAttribute("aria-label")')).startsWith('一般'));
 const fallbackValues=await evaluate('[...document.querySelectorAll(".indicator-values b")].map(x=>x.textContent)');assert.ok(fallbackValues.length>=5);assert.ok(fallbackValues.every(v=>v!=="—"&&Number.isFinite(Number(v.replaceAll(",","").replace(" 倍","")))),JSON.stringify(fallbackValues));
 assert.ok(!(await evaluate('document.body.innerText')).includes('等待資料'));
 for(const label of ['週 K','月 K']){await evaluate(`[...document.querySelectorAll('[aria-label="K 線週期"] button')].find(b=>b.textContent==='${label}').click()`);await wait(80);assert.ok(await evaluate('Boolean(document.querySelector("svg.candles"))'));assert.ok((await evaluate('document.querySelector("svg.candles").getAttribute("aria-label")')).startsWith('一般'));}
 await evaluate(`document.querySelector('[aria-label="K 線週期"] button').click()`);providerRecovered=true;
 await until('[...document.querySelectorAll("button")].some(b=>b.textContent==="重試")');await evaluate('[...document.querySelectorAll("button")].find(b=>b.textContent==="重試").click()');await until('document.querySelector("svg.candles")?.getAttribute("aria-label").startsWith("還原")');
 const latest=await evaluate('document.querySelector(".ohlc").innerText'),adj=await touchFirst(),adjustedSVG=await evaluate('document.querySelector("svg.candles").innerHTML');assert.notEqual(adj,raw);assert.notEqual(adjustedSVG,rawSVG);
 const first=f.bars[0],factor=f.events[0].after_price/f.events[0].before_price;
 const format=n=>n.toLocaleString('zh-TW',{minimumFractionDigits:2,maximumFractionDigits:2});for(const k of ['open','high','low','close']){assert.ok(raw.includes(format(first[k])));assert.ok(adj.includes(format(first[k]*factor)))}assert.ok(latest.includes(format(f.bars.at(-1).close)));
 for(const label of ['週 K','月 K']){await evaluate(`[...document.querySelectorAll('[aria-label="K 線週期"] button')].find(b=>b.textContent==='${label}').click()`);await wait(80);assert.ok((await evaluate('document.querySelector(".ohlc").innerText')).includes(format(f.bars.at(-1).close)))}
 await evaluate(`document.querySelector('[aria-label="K 線週期"] button').click()`);await evaluate(`document.querySelector('[aria-label="價格模式"] button').click()`);await wait(80);assert.equal(await touchFirst(),raw);
 const before=apiRequests.filter(u=>u.includes('history=1')).length, correctedClose=format(f.bars.at(-1).close+.5);
 await evaluate('[...document.querySelectorAll("button")].find(b=>b.textContent==="↻ 強制重新整理").click()');await until(`document.querySelector('.ohlc')?.innerText.includes(${JSON.stringify(correctedClose)})`);
 await evaluate(`document.querySelector('[aria-label="價格模式"] button:nth-child(2)').click()`);await until('document.querySelector("svg.candles")?.getAttribute("aria-label").startsWith("還原")');assert.ok(apiRequests.filter(u=>u.includes('history=1')).length>before);
 const beforeReload=calls.length,readStart=performance.now();
 await cdp('Page.reload');await until('document.querySelector(".quick button")');await evaluate('[...document.querySelectorAll(".quick button")].find(b=>b.textContent==="2330").click()');await until('document.querySelector("svg.candles")');
 // Preload reads the prepared D1 series before the user selects adjusted mode.
 await wait(300);providerRecovered=false;
 await evaluate(`document.querySelector('[aria-label="價格模式"] button:nth-child(2)').click()`);await until('document.querySelector("svg.candles")?.getAttribute("aria-label").startsWith("還原")');
 assert.equal(calls.length,beforeReload,'reload and toggling modes use D1, even with every upstream offline');
 const cached=await mf.dispatchFetch('http://local/api/stock?history=1&id=2330');const cache=await cached.json();assert.equal(cache.diagnostics.cacheStatus,'HIT');assert.equal(cache.adjustmentStatus,'VALIDATED');
 const keys=(await db.prepare('SELECT key FROM data_snapshots WHERE key=?').bind('history-v6-local:2330').all()).results;assert.equal(keys.length,1);
 assert.equal(calls.filter(d=>d==='TaiwanStockPriceAdj').length,0,'external adjusted API is never needed');
 assert.equal((await db.prepare('SELECT COUNT(*) as n FROM data_snapshots WHERE key=?').bind('technical-history:lease:2330').first()).n,0,'background lease is released');
 console.log(JSON.stringify({result:'PASS',runtime:'actual stock page in Chromium + built production Worker + real local D1',viewport:'390x844',source:'captured TWSE prices/actions; deterministic FinMind corporate-action transport',rawTooltip:raw,adjustedTooltip:adj,latestTooltip:latest,sameDateCorrectionsInvalidated:true,historySnapshots:keys.length,externalAdjustedRequests:0,cacheStatus:cache.diagnostics.cacheStatus,historyRequests:apiRequests.filter(u=>u.includes('history=1')),checks:['all corporate sources fail: raw K, MA, KD, MACD, volume and summary remain visible','retry uses corporate references to calculate adjusted prices locally','raw/adjusted controls select different candle series','touch tooltip displays all four selected-mode OHLC','latest close unchanged','weekly/monthly aggregate adjusted daily series','return to raw restores original OHLC','same-date correction obtains a new financial generation','reload and mode selection use persisted D1 with all upstream offline','background lease releases after failed and successful preparation']},null,2));

}finally{await mf.dispose();ws?.close();chrome.kill('SIGTERM');await new Promise(r=>chrome.once('exit',r));await new Promise(r=>server.close(r));await rm(temp,{recursive:true,force:true})}
