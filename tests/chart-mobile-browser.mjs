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
 const {targetId}=await call('Target.createTarget',{url:'about:blank'});const {sessionId}=await call('Target.attachToTarget',{targetId,flatten:true});
 const send=(method,params={})=>call(method,params,sessionId);
 const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
 const wait=expression=>evaluate(`new Promise((resolve,reject)=>{let n=0;const poll=()=>{if(${expression})return resolve(true);if(++n>100)return reject(Error('UI timeout'));setTimeout(poll,25)};poll()})`);
 await send('Network.enable');await send('Network.setBlockedURLs',{urls:['http://*','https://*','ws://*','wss://*']});await send('Runtime.enable');await send('Page.enable');
 const {frameTree}=await send('Page.getFrameTree');
 const out=resolve('work/chart-mobile-evidence');await import('node:fs/promises').then(fs=>fs.mkdir(out,{recursive:true}));
 const measurements=[],shots=[];
 const load=async phase=>{await send('Page.setDocumentContent',{frameId:frameTree.frame.id,html:await readFile(resolve('tools/60m-mobile-'+phase+'.html'),'utf8')});try{await wait(`document.querySelector('.candle-gesture-surface')`);}catch(e){console.log(await evaluate(`document.body.innerText.slice(0,1800)`));console.log('exceptions',exceptions,browserErrors);throw e;}await evaluate(`new Promise(r=>setTimeout(r,120))`);};
 const screenshot=async name=>{const r=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});await writeFile(join(out,name),Buffer.from(r.data,'base64'));shots.push(name);};
 const boxes=selector=>evaluate(`Array.from(document.querySelectorAll(${JSON.stringify(selector)})).map(e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,text:e.textContent}})`);
 const metrics=()=>evaluate(`(()=>{const s=document.querySelector('.candles'),clip=s.querySelector('clipPath rect'),r=clip.getBoundingClientRect();return {container:document.querySelector('.candle-gesture-surface').getBoundingClientRect().width,svgUnits:s.viewBox.baseVal.width,plotPixels:clip.width.baseVal.value*Math.abs(s.getScreenCTM().a),axisTexts:Array.from(s.querySelectorAll('.candle-axis')).slice(0,4).map(e=>e.textContent),lineY:Array.from(s.querySelectorAll('.resonance-cdp-line line')).map(e=>+e.getAttribute('y1'))};})()`);
 for(const width of [390,430,1440])for(const theme of ['light','dark']){
  await send('Emulation.setDeviceMetricsOverride',{width,height:1100,deviceScaleFactor:1,mobile:width<760});
  await load('before');await evaluate(`document.documentElement.dataset.theme='${theme}'`);const before=await metrics();await screenshot(`before-${width}-${theme}.png`);
  const oldBoxes=await boxes('.resonance-cdp-line text');const overlaps=oldBoxes.some((a,i)=>oldBoxes.some((b,j)=>j>i&&Math.min(a.y+a.h,b.y+b.h)>Math.max(a.y,b.y)&&Math.min(a.x+a.w,b.x+b.w)>Math.max(a.x,b.x)));
  await load('after');await evaluate(`document.documentElement.dataset.theme='${theme}'`);const after=await metrics();await screenshot(`after-${width}-${theme}.png`);
  assert.ok(after.plotPixels>before.plotPixels,JSON.stringify({width,theme,before,after}));assert.deepEqual(after.lineY,before.lineY,'true price line Y unchanged in dense fixture');
  assert.ok(after.axisTexts.every(t=>!t.includes(',')));
  const rect=await evaluate(`(()=>{const e=document.querySelector('.candles');return e.viewBox.baseVal.width})()`);
  assert.equal(await evaluate(`Array.from(document.querySelectorAll('[data-price-axis]')).every(e=>{const b=e.getBBox();return b.x>=0&&b.x+b.width<=${rect}})`),true,'axis text contained');
  for(const scenario of ['dense','overlap','upper','lower']){
   await evaluate(`document.querySelector('[data-case=${scenario}]').click()`);await evaluate(`new Promise(r=>setTimeout(r,100))`);
   assert.equal(await evaluate(`document.querySelectorAll('[data-cdp-price-line]').length`),5);
   const sel=width<760?'[data-cdp-list-item]':'[data-cdp-label] text';const labels=await boxes(sel);assert.equal(labels.length,5);
   assert.equal(labels.some((a,i)=>labels.some((b,j)=>j>i&&Math.min(a.y+a.h,b.y+b.h)>Math.max(a.y,b.y)+.5&&Math.min(a.x+a.w,b.x+b.w)>Math.max(a.x,b.x)+.5)),false,'overlapping labels '+scenario);
   assert.equal(await evaluate(`Array.from(document.querySelectorAll('[data-cdp-level]')).every(e=>+e.dataset.cdpPrice===window.__chartModel.reference.levels[e.dataset.cdpLevel])`),true);
   assert.equal(await evaluate(`document.documentElement.scrollWidth<=innerWidth`),true);
   assert.equal(await evaluate(`Array.from(document.querySelectorAll('.candle-tooltip b,[data-cdp-label] text,[data-cdp-list-item] dd,.resonance-current-price text,.resonance-zone-list span,.resonance-evidence b')).every(e=>!e.textContent.includes(',')||e.closest('.candle-tooltip')&&e.parentElement.textContent.startsWith('量'))`),true,'price grouping removed, volume exempt');
   if(scenario!=='dense')await screenshot(`after-${width}-${theme}-${scenario}.png`);
  }
  // Existing controls, pointer pan, crosshair and MA toggles keep working.
  await evaluate(`document.querySelector('[data-case=dense]').click();document.querySelector('.candle-gesture-surface').scrollIntoView({block:'center',behavior:'instant'})`);
  const initial=await evaluate(`+document.querySelector('.candle-gesture-surface').dataset.viewportCount`);
  await evaluate(`document.querySelector('[aria-label="放大 K 線"]').click()`);assert.ok(await evaluate(`+document.querySelector('.candle-gesture-surface').dataset.viewportCount`)<initial);
  await evaluate(`document.querySelector('[aria-label="縮小 K 線"]').click()`);await evaluate(`Array.from(document.querySelectorAll('.chart-viewport-tools button')).find(e=>e.textContent==='重設').click()`);
  const surface=(await boxes('.candle-gesture-surface'))[0];const start=await evaluate(`+document.querySelector('.candle-gesture-surface').dataset.viewportStart`),x=surface.x+surface.w*.4,y=surface.y+surface.h*.4;
  await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,x,y,clickCount:1});await send('Input.dispatchMouseEvent',{type:'mouseMoved',button:'left',buttons:1,x:x+70,y});await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,x:x+70,y,clickCount:1});
  assert.ok(await evaluate(`+document.querySelector('.candle-gesture-surface').dataset.viewportStart`)<start,'horizontal pan');
  await evaluate(`document.querySelector('.candle-gesture-surface').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}))`);
  for(const ma of ['m5','m10','m20','m60']){assert.ok(await evaluate(`document.querySelector('path[data-ma=${ma}]')!==null`));const n=ma.slice(1);await evaluate(`Array.from(document.querySelectorAll('.resonance-ma-controls button')).find(e=>e.textContent==='MA${n}').click()`);assert.equal(await evaluate(`document.querySelector('path[data-ma=${ma}]')===null`),true);await evaluate(`Array.from(document.querySelectorAll('.resonance-ma-controls button')).find(e=>e.textContent==='MA${n}').click()`);}
  await evaluate(`Array.from(document.querySelectorAll('.chart-viewport-tools button')).find(e=>e.textContent==='重設').click()`);
  assert.ok(await evaluate(`document.querySelectorAll('[data-pivot]').length`)>0);
  await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
  const touchBox=(await boxes('.candle-gesture-surface'))[0],tx=touchBox.x+touchBox.w/2,ty=touchBox.y+touchBox.h*.4,beforePinch=await evaluate(`+document.querySelector('.candle-gesture-surface').dataset.viewportCount`);
  await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:tx-35,y:ty},{x:tx+35,y:ty}]});
  await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:tx-60,y:ty},{x:tx+60,y:ty}]});
  await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  assert.ok(await evaluate(`+document.querySelector('.candle-gesture-surface').dataset.viewportCount`)<beforePinch,'pinch zoom');
  await send('Emulation.setTouchEmulationEnabled',{enabled:false});
  measurements.push({width,theme,beforePlotPixels:+before.plotPixels.toFixed(2),afterPlotPixels:+after.plotPixels.toFixed(2),addedPixels:+(after.plotPixels-before.plotPixels).toFixed(2),beforeCdpOverlaps:overlaps,scenarios:4,labelsClear:true,panZoomMa:true,pinch:true});
 }
 assert.equal(exceptions,0,JSON.stringify(browserErrors));assert.deepEqual(requests.filter(x=>/^https?:|^wss?:/.test(x)),[]);
 await writeFile(join(out,'measurements.json'),JSON.stringify({measurements,realMarketData:false,externalRequests:0,shots},null,2));console.log(JSON.stringify({measurements,externalRequests:0,exceptions,realMarketData:false}));
}finally{chrome.kill('SIGTERM');await new Promise(r=>{if(chrome.exitCode!==null)r();else{chrome.once('exit',r);setTimeout(r,3000);}});await rm(dir,{recursive:true,force:true,maxRetries:3});}
