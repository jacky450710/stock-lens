// Same standalone HTML in a local in-memory document. Managed Chromium blocks
// file:// by administrator policy; do not bypass it or claim Safari/file QA.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const dir=await mkdtemp(join(tmpdir(),'cdp-hour-preview-'));
const chrome=spawn('/usr/bin/chromium',['--headless','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--remote-debugging-pipe',`--user-data-dir=${join(dir,'profile')}`],{stdio:['ignore','ignore','pipe','pipe','pipe'],env:{...process.env,XDG_CONFIG_HOME:join(dir,'config'),XDG_CACHE_HOME:join(dir,'cache')}});
let next=0,buffer='',exceptions=0,stderr='';const pending=new Map(),requests=[],browserErrors=[];
chrome.stderr.on('data',chunk=>{stderr=(stderr+chunk.toString()).slice(-2000);});
const disconnected=()=>{for(const p of pending.values())p.reject(Error('Local Chromium disconnected: '+stderr));pending.clear();};
chrome.stdio[3].on('error',disconnected);chrome.stdio[4].on('error',disconnected);chrome.on('exit',disconnected);
chrome.stdio[4].on('data',chunk=>{
 buffer+=chunk.toString();let end;
 while((end=buffer.indexOf('\0'))>=0){
  const message=JSON.parse(buffer.slice(0,end));buffer=buffer.slice(end+1);
  if(message.id){const p=pending.get(message.id);if(p){pending.delete(message.id);message.error?p.reject(Error(message.error.message)):p.resolve(message.result);}}
  if(message.method==='Runtime.exceptionThrown')exceptions++;
  if(message.method==='Log.entryAdded'&&message.params.entry.level==='error')browserErrors.push(message.params.entry.text);
  if(message.method==='Network.requestWillBeSent')requests.push(message.params.request.url);
 }
});
const call=(method,params={},sessionId)=>new Promise((resolve,reject)=>{
 const id=++next;const timeout=setTimeout(()=>{pending.delete(id);reject(Error('Local browser timeout: '+method));},12000);
 pending.set(id,{resolve:r=>{clearTimeout(timeout);resolve(r);},reject:e=>{clearTimeout(timeout);reject(e);}});
 chrome.stdio[3].write(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})})+'\0');
});
try{
 const {targetId}=await call('Target.createTarget',{url:'about:blank'});
 const {sessionId}=await call('Target.attachToTarget',{targetId,flatten:true});
 const send=(method,params={})=>call(method,params,sessionId);
 const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
 const wait=expression=>evaluate(`new Promise((resolve,reject)=>{let n=0;const poll=()=>{if(${expression})return resolve(true);if(++n>150)return reject(Error('UI timeout: '+${JSON.stringify(expression)}));setTimeout(poll,30)};poll()})`);
 await send('Runtime.enable');await send('Page.enable');await send('Network.enable');
 const html=await readFile(resolve('tools/one-tap-ui-preview.html'),'utf8');
 chrome.stdio[4].on('data',()=>{});
 // Intercept the single synthetic document. The bundled app replaces fetch with
 // in-memory responses; CSP prohibits all actual outbound connections.
 let fetchBuffer='';
 const interception=async message=>{if(message.method!=='Fetch.requestPaused')return;const p=message.params;if(p.resourceType==='Document')await send('Fetch.fulfillRequest',{requestId:p.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'text/html'}],body:Buffer.from(html).toString('base64')});else await send('Fetch.failRequest',{requestId:p.requestId,errorReason:'BlockedByClient'});};
 chrome.stdio[4].on('data',chunk=>{fetchBuffer+=chunk.toString();let i;while((i=fetchBuffer.indexOf('\0'))>=0){const m=JSON.parse(fetchBuffer.slice(0,i));fetchBuffer=fetchBuffer.slice(i+1);void interception(m);}});
 await send('Fetch.enable',{patterns:[{urlPattern:'*'}]});
 const results=[];await import('node:fs/promises').then(fs=>fs.mkdir('work/one-tap-screenshots',{recursive:true}));
 const posts=id=>evaluate(`window.__previewRequests.filter(r=>r.path==='/api/stock'&&r.method==='POST'&&r.id===${JSON.stringify(id)}).length`);
 const clickTile=async id=>{await evaluate(`document.querySelector('.heatmap-canvas').scrollIntoView({block:'start',behavior:'instant'})`);const p=await evaluate(`window.__previewTile(${JSON.stringify(id)})`);await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,x:p.x,y:p.y});await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,x:p.x,y:p.y});};
 for(const width of [390,430,1440]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<760});
  await send('Page.navigate',{url:'https://offline.invalid/'});
  await wait(`document.querySelector('.heatmap-canvas canvas')&&window.__previewTile`);
  await evaluate(`window.__heatmapNode=document.querySelector('.heatmap-canvas canvas');true`);
  await clickTile('2330');await clickTile('2330');
  try{await wait(`document.querySelector('#stock-analysis-start')?.textContent.includes('台積電')&&document.querySelector('.stock-detail-tabs')`);}catch(e){console.log(await evaluate(`JSON.stringify({requests:window.__previewRequests,anchor:document.querySelector('#stock-analysis-start')?.textContent,text:document.body.innerText.slice(-1800),errors:${JSON.stringify(browserErrors)}})`));throw e;}
  await evaluate(`new Promise(r=>setTimeout(r,500))`);
  assert.equal(await posts('2330'),1,'in-flight duplicate');
  assert.equal(await evaluate(`document.querySelectorAll('.heatmap-picked').length`),0);
  await evaluate(`window.__analysisNode=document.querySelector('#stock-analysis-start');true`);
  await clickTile('2330');assert.equal(await posts('2330'),1,'loaded duplicate');
  await clickTile('2454');await wait(`document.querySelector('#stock-analysis-start')?.textContent.includes('聯發科')`);await evaluate(`new Promise(r=>setTimeout(r,300))`);
  assert.equal(await posts('2454'),1);
  assert.equal(await evaluate(`window.__analysisNode===document.querySelector('#stock-analysis-start')&&window.__heatmapNode===document.querySelector('.heatmap-canvas canvas')`),true);
  assert.equal(await evaluate(`window.__previewScrolls.filter(s=>s.id==='stock-analysis-start').at(-1).options.block`),width<760?'start':'nearest');
  const before=await evaluate(`window.__previewRequests.filter(r=>r.path==='/api/stock'&&r.method==='POST').length`);
  for(const tab of ['technical','fundamentals','overview','decision','chips']){
   await evaluate(`document.getElementById('stock-tab-${tab}').click()`);await evaluate(`new Promise(r=>setTimeout(r,120))`);
  }
  assert.equal(await evaluate(`window.__previewRequests.filter(r=>r.path==='/api/stock'&&r.method==='POST').length`),before);
  for(const theme of ['light','dark']){
   await evaluate(`if(document.documentElement.dataset.theme!=='${theme}')document.querySelector('[data-premium-theme-toggle]').click()`);
   await wait(`document.documentElement.dataset.theme==='${theme}'`);
   assert.equal(await evaluate(`document.querySelectorAll('[data-premium-theme-toggle]').length`),2);
   assert.equal(await evaluate(`document.documentElement.scrollWidth<=innerWidth+1`),true,`overflow ${width} ${theme}`);
   assert.equal(await evaluate(`document.querySelectorAll('.cdp-hour-summary button[data-premium-theme-toggle]').length`),0);
   await evaluate(`document.getElementById('stock-tab-decision').click()`);await wait(`document.querySelector('.cdp-hour-summary')`);await evaluate(`document.querySelector('.cdp-hour-summary').scrollIntoView({block:'center',behavior:'instant'})`);
   assert.equal(await evaluate(`getComputedStyle(document.querySelector('.cdp-hour-summary')).color===getComputedStyle(document.querySelector('.premium-main')).color`),true);
   const image=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(resolve(`work/one-tap-screenshots/${width}-${theme}.png`),Buffer.from(image.data,'base64'));
  }
  // Real filter controls retain the original canvas and do not refetch the market.
  const hm=await evaluate(`window.__previewRequests.filter(r=>r.path==='/api/market-heatmap').length`);
  await evaluate(`Array.from(document.querySelectorAll('.heatmap-controls button')).find(b=>b.textContent==='50').click();Array.from(document.querySelectorAll('.heatmap-controls button')).find(b=>b.textContent==='上櫃').click()`);
  await wait(`document.querySelector('.heatmap-scope b').textContent.includes('1／1')`);
  assert.equal(await evaluate(`window.__previewRequests.filter(r=>r.path==='/api/market-heatmap').length`),hm);
  await evaluate(`localStorage.clear()`);
  results.push({width,themes:2,oneTap:true,sameAnalysisNode:true,duplicatePosts:0,filterRefetch:0});
 }

 // Race: a slow previous stock must never overwrite the newer selection.
 await evaluate(`localStorage.clear()`);await send('Page.navigate',{url:'https://offline.invalid/'});await wait(`document.querySelector('.heatmap-canvas canvas')`);
 await clickTile('2330');await clickTile('3017');await evaluate(`new Promise(r=>setTimeout(r,650))`);
 assert.equal(await evaluate(`document.querySelector('#stock-analysis-start').textContent.includes('奇鋐')&&document.querySelector('.premium-stock-code').textContent.includes('3017')`),true);
 await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await clickTile('3017');
 assert.equal(await evaluate(`window.__previewScrolls.filter(s=>s.id==='stock-analysis-start').at(-1).options.behavior`),'auto');
 if(process.argv.includes('--locked')){
  await send('Page.addScriptToEvaluateOnNewDocument',{source:'window.__previewDeny=true;'});
  await send('Page.navigate',{url:'https://offline.invalid/'});await wait(`document.body?.textContent.includes('本地試用登入測試')||document.querySelector('form')`);
  assert.equal(await evaluate(`document.querySelector('.heatmap-canvas')===null&&window.__previewRequests.every(r=>r.path!=='/api/stock'&&r.path!=='/api/market-heatmap')`),true);
 }
 assert.equal(exceptions,0,'browser exceptions: '+browserErrors.join(';'));
 assert.equal(requests.some(u=>/^https?:/.test(u)&&!u.startsWith('https://offline.invalid/')),false);
 console.log(JSON.stringify({results,realMarketData:false,productionRequests:0,exceptions,latestSelectionWins:true,reducedMotion:true,lockedAnonymousBlocked:process.argv.includes('--locked')}));
}finally{chrome.kill('SIGTERM');await new Promise(r=>{if(chrome.exitCode!==null)r();else{chrome.once('exit',r);setTimeout(r,3000);}});await rm(dir,{recursive:true,force:true,maxRetries:3});}
