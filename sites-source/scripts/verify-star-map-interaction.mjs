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
const base=[{id:'2330',name:'台積電',industry:'半導體',segment:'晶圓代工',classificationConfidence:'High',foreign:100,trust:200,dealer:300,total:600,close:100,changePct:1.2,volume:1e6,turnover:1e8},{id:'6488',name:'環球晶',industry:'半導體',segment:'矽晶圓',classificationConfidence:'High',foreign:10,trust:20,dealer:30,total:60,close:100,changePct:-.6,volume:1e6,turnover:1e8},{id:'2308',name:'台達電',industry:'電子',segment:'電源',classificationConfidence:'High',foreign:-100,trust:-200,dealer:-300,total:-600,close:100,changePct:2,volume:1e6,turnover:1e8}];
window.renderStar=(next=false)=>{const rows=base.map((r,i)=>({...r,turnover:next&&i===1?3e8:r.turnover,total:next&&i===1?600:r.total}));const days=Array.from({length:10},(_,i)=>({date:'2026-09-'+String(21+i).padStart(2,'0'),rows:rows.map(r=>({...r,total:r.total*(i<5?.3:1)}))}));root.render(<FundFlowMap days={days} rows={rows} date="2026-09-30" source="官方 fixture" fetchedAt="2026-09-30T06:00:00Z" onPick={()=>{}}/>)};window.renderStar();`;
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
 for(let i=0;i<30;i++){if(await evaluate("typeof window.renderStar==='function' && document.querySelectorAll('.fund-bubble').length===3"))break;await wait(100)}
 await wait(1000);
 assert.equal(await evaluate("document.querySelectorAll('.fund-bubble').length"),3,await evaluate("document.body.innerText"));
 const before=await evaluate(`(()=>{const b=[...document.querySelectorAll('.fund-bubble')].find(b=>b.textContent.includes('矽晶圓'));window.retainedBubble=b;return {left:parseFloat(getComputedStyle(b).left),top:parseFloat(getComputedStyle(b).top),width:parseFloat(getComputedStyle(b).width),transition:getComputedStyle(b).transitionProperty}})()`);
 assert.ok(before.transition.includes('width')&&before.transition.includes('height'));
 await evaluate('window.renderStar(true)');await wait(200);
 const during=await evaluate(`({same:window.retainedBubble.isConnected,left:parseFloat(getComputedStyle(window.retainedBubble).left),width:parseFloat(getComputedStyle(window.retainedBubble).width)})`);assert.equal(during.same,true);
 await wait(1000);
 const after=await evaluate(`({left:parseFloat(getComputedStyle(window.retainedBubble).left),width:parseFloat(getComputedStyle(window.retainedBubble).width)})`);
 assert.notEqual(before.left,after.left);assert.notEqual(before.width,after.width);assert.ok(Math.abs(during.left-before.left)<Math.abs(after.left-before.left));assert.ok(Math.abs(during.width-before.width)<Math.abs(after.width-before.width));
 const touch=async selector=>{
  const point=await evaluate(`(()=>{const b=${selector};b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...point,radiusX:2,radiusY:2}]});await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await wait(100);
 };
 await touch("[...document.querySelectorAll('.fund-bubble')].find(b=>b.textContent.includes('晶圓代工'))");
 const details=await evaluate(`(()=>{const p=document.querySelector('.sector-detail');return {text:p.textContent,position:getComputedStyle(p).position,selected:!!document.querySelector('.fund-bubble[aria-pressed=true]')}})()`);
 assert.equal(details.position,'fixed');assert.equal(details.selected,true);
 for(const word of ['台積電','2330','漲跌幅','法人估算','成交值','資金流入','晶圓代工'])assert.ok(details.text.includes(word),word);
 await touch("[...document.querySelectorAll('.fund-bubble')].find(b=>b.textContent.includes('電源'))");assert.ok((await evaluate("document.querySelector('.sector-detail').textContent")).includes('台達電'));
 // Tap an unobstructed canvas corner to close the persistent selection.
 const blank=await evaluate(`(()=>{const c=document.querySelector('.star-canvas');c.scrollIntoView({block:'start'});const r=c.getBoundingClientRect();return {x:r.x+5,y:r.y+10}})()`);
 await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[blank]});await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await wait(100);assert.equal(await evaluate("!!document.querySelector('.fund-bubble[aria-pressed=true]')"),false);
 await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await wait(100);
 const reduced=await evaluate(`(()=>{const b=document.querySelector('.fund-bubble');return {transition:getComputedStyle(b).transitionDuration,animation:getComputedStyle(b).animationName,playDisabled:document.querySelector('.play').disabled}})()`);
 assert.equal(reduced.transition,'0s');assert.equal(reduced.animation,'none');assert.equal(reduced.playDisabled,true);
 console.log(JSON.stringify({result:'PASS',browser:'Chromium',viewport:'390x844',checks:['same DOM node on data update','intermediate coordinate interpolation','intermediate size interpolation','real touch selection with all core data','touch switches selection','blank touch closes','fixed mobile detail','reduced motion disables transitions, animation and replay'],coordinateDelta:+(after.left-before.left).toFixed(2),sizeDelta:+(after.width-before.width).toFixed(2)},null,2));
}finally{ws?.close();chrome.kill('SIGTERM');await new Promise(r=>chrome.once('exit',r));await new Promise(r=>server.close(r));await rm(temp,{recursive:true,force:true})}
