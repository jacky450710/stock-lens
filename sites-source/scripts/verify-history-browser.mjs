// Real Chromium touch/CSS checks against the actual component, without deploying a Site.
import {build} from 'esbuild';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
const temp=await mkdtemp(join(tmpdir(),'stock-star-browser-'));
const entry=`import React from 'react';import {createRoot} from 'react-dom/client';import {FundFlowMap} from ${JSON.stringify(resolve('components/stock/fund-flow-map.tsx'))};
const root=createRoot(document.getElementById('app'));
const dates=[];for(let d=new Date('2026-10-02T12:00:00Z');dates.length<30;d.setUTCDate(d.getUTCDate()-1)){if(d.getUTCDay()!==0&&d.getUTCDay()!==6)dates.unshift(d.toISOString().slice(0,10));}
const days=dates.map((date,i)=>({date,rows:[['2330','台積電','晶圓代工',.2+i*.01],['6488','環球晶','矽晶圓',.7-i*.01],['2308','台達電','電源',-.2-i*.01],['3008','大立光','光學',-.7+i*.01]].map(([id,name,segment,n])=>({id,name,industry:segment,segment,classificationConfidence:'High',market:id==='6488'?'上櫃':'上市',foreign:n*1e6,trust:0,dealer:0,total:n*1e6,close:100,changePct:1,turnover:1e8,volume:1e6}))}));
window.renderHistory=(count=30)=>root.render(<FundFlowMap days={days.slice(-count)} rows={days.at(-1).rows} date="2026-10-02" source="deterministic financial fixtures" fetchedAt="2026-10-02T08:00:00Z" onPick={()=>{}}/>);window.renderHistory();`;
const bundled=await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'tsx'},bundle:true,format:'iife',write:false,jsx:'automatic',tsconfig:resolve('tsconfig.json'),define:{'process.env.NODE_ENV':'"production"'}});
await writeFile(join(temp,'bundle.js'),bundled.outputFiles[0].text);
await writeFile(join(temp,'test.html'),`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${await readFile('app/globals.css','utf8')}</style><div id="app"></div><script src="bundle.js"></script>`);
const server=createServer(async(req,res)=>{const file=req.url==='/bundle.js'?'bundle.js':'test.html';res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':'text/html');res.end(await readFile(join(temp,file)))});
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
 for(let i=0;i<30;i++){if(await evaluate("typeof window.renderHistory==='function' && document.querySelectorAll('.fund-bubble').length===4"))break;await wait(100)}
 await wait(800);
 const rows=()=>evaluate("[...document.querySelectorAll('.fund-bubble')].map(b=>({quadrant:b.dataset.quadrant,strength:b.dataset.strength,acceleration:b.dataset.acceleration,period:b.dataset.period,left:b.style.left,top:b.style.top}))");
 const first=await rows();assert.equal(first.length,4);assert.equal(new Set(first.map(r=>r.quadrant)).size,4);assert.ok(new Set(first.map(r=>r.top)).size>1);
 for(const p of [5,10,20]){assert.equal(await evaluate(`[...document.querySelectorAll('.control-group button')].find(b=>b.textContent==='${p}日').disabled`),false);await evaluate(`[...document.querySelectorAll('.control-group button')].find(b=>b.textContent==='${p}日').click()`);await wait(800);const r=await rows();assert.ok(r.every(x=>x.period===String(p)));assert.equal(new Set(r.map(x=>x.quadrant)).size,4);assert.notDeepEqual(r.map(x=>[x.strength,x.acceleration]),first.map(x=>[x.strength,x.acceleration]));assert.ok(r.every(x=>!x.left.includes('NaN')&&!x.top.includes('NaN')))}
 await evaluate('window.renderHistory(7)');await wait(900);
 assert.equal(await evaluate("[...document.querySelectorAll('.control-group button')].find(b=>b.textContent==='5日').disabled"),false);
 for(const p of [10,20])assert.equal(await evaluate(`[...document.querySelectorAll('.control-group button')].find(b=>b.textContent==='${p}日').disabled`),true);
 assert.ok((await evaluate("document.body.innerText")).includes('7 個有效交易日'));
 await evaluate("[...document.querySelectorAll('.control-group button')].find(b=>b.textContent==='今日').click()");await evaluate('window.renderHistory(1)');await wait(900);const one=await rows();assert.equal(one.length,4);assert.ok(one.every(r=>r.acceleration==='unknown'));assert.ok(one.every(r=>!r.top.includes('NaN')));
 console.log(JSON.stringify({result:'PASS',browser:'Chromium',viewport:'390x844',network:'deterministic financial fixtures',checks:['5/10/20 enabled only with verified history','all four data-driven quadrants','nonidentical Y positions','selected period changes actual strength and acceleration','seven days disables 10/20 with explicit reason','missing prior window is unknown and never NaN']},null,2));
}finally{ws?.close();chrome.kill('SIGTERM');await new Promise(r=>chrome.once('exit',r));await new Promise(r=>server.close(r));await rm(temp,{recursive:true,force:true})}
