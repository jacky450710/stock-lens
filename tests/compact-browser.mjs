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
 const {targetId}=await call('Target.createTarget',{url:'about:blank'});const {sessionId}=await call('Target.attachToTarget',{targetId,flatten:true});const send=(method,params={})=>call(method,params,sessionId);
 const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
 const wait=expression=>evaluate(`new Promise((resolve,reject)=>{let n=0;const poll=()=>{if(${expression})return resolve(true);if(++n>180)return reject(Error('UI timeout: '+${JSON.stringify(expression)}));setTimeout(poll,25)};poll()})`);
 await send('Runtime.enable');await send('Page.enable');await send('Network.enable');
 let html='',fetchBuffer='';
 chrome.stdio[4].on('data',chunk=>{fetchBuffer+=chunk.toString();let i;while((i=fetchBuffer.indexOf('\0'))>=0){const m=JSON.parse(fetchBuffer.slice(0,i));fetchBuffer=fetchBuffer.slice(i+1);if(m.method==='Fetch.requestPaused'){const p=m.params;void (p.resourceType==='Document'?send('Fetch.fulfillRequest',{requestId:p.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'text/html'}],body:Buffer.from(html).toString('base64')}):send('Fetch.failRequest',{requestId:p.requestId,errorReason:'BlockedByClient'}));}}});
 await send('Fetch.enable',{patterns:[{urlPattern:'*'}]});
 const out=resolve('work/compact-evidence');await import('node:fs/promises').then(fs=>fs.mkdir(out,{recursive:true}));
 const metrics=()=>evaluate(`(()=>{const surface=document.querySelector('.candle-gesture-surface'),svg=surface.querySelector('svg'),clip=svg.querySelector('clipPath rect'),m=svg.getScreenCTM(),body=svg.querySelector('g[clip-path] > g > rect'),wick=body.parentElement.querySelector('line'),panel=surface.closest('.panel'),p=panel.getBoundingClientRect(),box=svg.getBoundingClientRect(),plotRight=m.e+(clip.x.baseVal.value+clip.width.baseVal.value)*m.a;return {axisWidth:box.right-plotRight,plotWidth:clip.width.baseVal.value*m.a,firstCandleTop:wick.getBoundingClientRect().top-p.top,infoHeight:box.top-p.top,axisTexts:Array.from(svg.querySelectorAll('.candle-axis')).slice(0,4).map(e=>e.textContent),container:surface.getBoundingClientRect().width};})()`);
 const load=async(scene,phase,symbol,theme)=>{
 html=await readFile(resolve('tools/compact-'+scene+'-'+phase+'.html'),'utf8');await send('Page.navigate',{url:`https://offline.invalid/?stock=${symbol}&detailTab=technical&scene=${scene}&phase=${phase}`});
 if(scene==='technical'){
  await wait(`document.querySelector('#stock-tab-technical')&&document.body.textContent.includes('最新完成日 K：')`);await evaluate(`document.getElementById('stock-tab-technical').click()`);await wait(`document.querySelector('[aria-label="K 線週期"]')`);await evaluate(`Array.from(document.querySelectorAll('[aria-label="K 線週期"] button')).find(b=>b.textContent==='60 分').click()`);await wait(`document.querySelector('.chart-viewport-tools span')?.textContent.includes('/ 130 根')&&document.querySelector('[aria-label="價格模式"] button')?.disabled===true`);
 }
 await wait(`document.querySelector('.candle-gesture-surface')&&document.querySelector('.candle-tooltip')`);await evaluate(`new Promise(r=>setTimeout(r,120))`);
 await evaluate(`if(document.documentElement.dataset.theme!=='${theme}')document.querySelector('[data-premium-theme-toggle]').click()`);await wait(`document.documentElement.dataset.theme==='${theme}'`);await evaluate(`new Promise(r=>setTimeout(r,100))`);
 await evaluate(`(()=>{const p=document.querySelector('.candle-gesture-surface').closest('.panel').getBoundingClientRect();window.scrollTo({top:scrollY+p.top-72,behavior:'instant'})})()`);
 };
 const screenshot=async name=>{await evaluate(`(()=>{let e=document.getElementById('qa-watermark');if(!e){e=document.createElement('div');e.id='qa-watermark';e.textContent='離線合成排版驗收｜非正式行情';e.style.cssText='position:fixed;bottom:0;left:0;right:0;z-index:2147483647;background:#0b1729;color:#f4f8ff;font:12px/22px sans-serif;text-align:center;pointer-events:none';document.body.append(e)}})()`);const r=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(join(out,name),Buffer.from(r.data,'base64'));};
 const results=[];
 for(const width of [390,430,1440])for(const theme of ['light','dark'])for(const symbol of ['8996','2330'])for(const scene of ['technical','decision']){
 await send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<760});
 await load(scene,'before',symbol,theme);const before=await metrics();if(symbol==='8996')await screenshot(`${scene}-${width}-${theme}-before.png`);
 await load(scene,'after',symbol,theme);const after=await metrics();if(symbol==='8996')await screenshot(`${scene}-${width}-${theme}-after.png`);
 assert.ok(after.plotWidth>before.plotWidth,JSON.stringify({scene,width,symbol,before,after}));assert.ok(after.axisWidth<before.axisWidth);
 if(width<760)assert.ok(after.infoHeight<before.infoHeight,JSON.stringify({scene,width,symbol,before,after}));
 assert.equal(await evaluate(`document.documentElement.scrollWidth<=innerWidth+1`),true);
 assert.ok(after.axisTexts.every(t=>!t.includes(',')));
 assert.equal(await evaluate(`Array.from(document.querySelectorAll('.candle-axis')).slice(0,4).every(e=>{const b=e.getBoundingClientRect(),s=e.closest('svg').getBoundingClientRect();return b.right<=s.right+.5&&b.left>=s.left})`),true);
 if(width<760)assert.equal(await evaluate(`getComputedStyle(document.querySelector('[data-price-axis]')).fontSize`),'12px');
 const buttons=await evaluate(`Array.from(document.querySelectorAll('.chart-viewport-tools button')).map(e=>({w:e.getBoundingClientRect().width,h:e.getBoundingClientRect().height}))`);assert.ok(buttons.every(b=>b.w>=44&&b.h>=44));
 if(scene==='technical'){
 assert.equal(await evaluate(`document.querySelector('.intraday-compact-status summary').textContent.includes('130根')`),true);
 assert.equal(await evaluate(`document.querySelector('.intraday-compact-status details').open`),false);
 await evaluate(`document.querySelector('.intraday-compact-status summary').click()`);assert.equal(await evaluate(`document.querySelector('.intraday-compact-status details').textContent.includes('EXPLICIT SYNTHETIC LAYOUT ONLY')`),true);await evaluate(`document.querySelector('.intraday-compact-status summary').click()`);
 assert.equal(await evaluate(`window.__previewRequests.filter(r=>r.path==='/api/intraday').length`),1,'no extra API for compact summary/details');
 }else{
 const selector=width<760?'[data-cdp-list-item]':'[data-cdp-label] text';
 const boxes=await evaluate(`Array.from(document.querySelectorAll('${selector}')).map(e=>{const b=e.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height}})`);assert.equal(boxes.length,5);
 assert.equal(boxes.some((a,i)=>boxes.some((b,j)=>j>i&&Math.min(a.x+a.w,b.x+b.w)>Math.max(a.x,b.x)+.5&&Math.min(a.y+a.h,b.y+b.h)>Math.max(a.y,b.y)+.5)),false);
 }
 // Zoom, pan and crosshair still use actual chart handlers.
 const initial=await evaluate(`+document.querySelector('.candle-gesture-surface').dataset.viewportCount`);await evaluate(`document.querySelector('[aria-label="放大 K 線"]').click()`);assert.ok(await evaluate(`+document.querySelector('.candle-gesture-surface').dataset.viewportCount`)<initial);await evaluate(`Array.from(document.querySelectorAll('.chart-viewport-tools button')).find(e=>e.textContent==='重設').click()`);
 await evaluate(`document.querySelector('.candle-gesture-surface').scrollIntoView({block:'center',behavior:'instant'})`);
 const p=await evaluate(`(()=>{const r=document.querySelector('.candle-gesture-surface').getBoundingClientRect();return {x:r.x+r.width*.4,y:r.y+r.height*.35}})()`),start=await evaluate(`+document.querySelector('.candle-gesture-surface').dataset.viewportStart`);
 await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,...p});await send('Input.dispatchMouseEvent',{type:'mouseMoved',button:'left',buttons:1,x:p.x+60,y:p.y});await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,x:p.x+60,y:p.y});assert.ok(await evaluate(`+document.querySelector('.candle-gesture-surface').dataset.viewportStart`)<start);
 await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,...p});await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,...p});
 await evaluate(`document.querySelector('.candle-gesture-surface').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}))`);
 assert.ok(await evaluate(`document.querySelector('.candle-tooltip').textContent.includes('量')`));assert.equal(await evaluate(`['m5','m10','m20','m60'].every(k=>document.querySelector('path[data-ma='+k+']'))`),true);
 results.push({width,theme,symbol,scene,before:Object.fromEntries(Object.entries(before).filter(([k,v])=>typeof v==='number').map(([k,v])=>[k,+v.toFixed(2)])),after:Object.fromEntries(Object.entries(after).filter(([k,v])=>typeof v==='number').map(([k,v])=>[k,+v.toFixed(2)])),savedInfoHeight:+(before.infoHeight-after.infoHeight).toFixed(2),addedPlotWidth:+(after.plotWidth-before.plotWidth).toFixed(2)});
 }
 assert.equal(exceptions,0,JSON.stringify(browserErrors));assert.equal(requests.some(u=>/^https?:/.test(u)&&!u.startsWith('https://offline.invalid/')),false);
 await writeFile(join(out,'measurements.json'),JSON.stringify({results,realMarketData:false,externalRequests:0,exceptions},null,2));console.log(JSON.stringify({results,realMarketData:false,externalRequests:0,exceptions}));
}finally{chrome.kill('SIGTERM');await new Promise(r=>{if(chrome.exitCode!==null)r();else{chrome.once('exit',r);setTimeout(r,3000);}});await rm(dir,{recursive:true,force:true,maxRetries:3});}
