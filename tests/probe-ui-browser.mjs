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

 const origin=process.env.PROBE_TEST_ORIGIN||'http://127.0.0.1:8921';
 const results=[];
 for(const width of [390,430,1440]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:950,deviceScaleFactor:1,mobile:width<760});
  await send('Page.navigate',{url:origin+'/'});
  await wait(`document.querySelector('.heatmap-canvas canvas')&&document.querySelector('.quick button')`);
  await evaluate(`Array.from(document.querySelectorAll('.quick button')).find(b=>b.textContent==='2330').click()`);
  await wait(`document.querySelector('.stock-detail-tabs')&&document.querySelector('.premium-stock-code')`);
  await evaluate(`document.getElementById('stock-tab-technical').click()`);
  await wait(`Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='60 分')`);
  await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='60 分').click()`);
  await wait(`document.querySelector('svg.candles')&&document.body.textContent.includes('MA60')`);
  for(const theme of ['dark','light']){
   await evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
   const state=await evaluate(`({synthetic:document.body.textContent.includes('合成測試行情'),candles:document.querySelectorAll('svg.candles').length,ma60:document.body.textContent.includes('MA60'),scrollWidth:document.documentElement.scrollWidth,width:innerWidth})`);
   assert(state.synthetic&&state.candles&&state.ma60);assert(state.scrollWidth<=width+1);
   results.push({width,theme,...state});
  }
  await evaluate(`document.getElementById('stock-tab-decision').click()`);
  await wait(`document.body.textContent.includes('CDP × 60分K 共振區')`);
 }
 assert.equal(exceptions,0,'browser exceptions: '+browserErrors.join(';'));
 assert.equal(requests.some(u=>/^https?:/.test(u)&&!u.startsWith(origin+'/')),false,'external browser request');
 assert.equal(requests.some(u=>u.startsWith(origin+'/api/')),false,'synthetic data should not reach server API');
 console.log(JSON.stringify({results,exceptions,externalRequests:0,serverApiRequests:0}));
}finally{chrome.kill('SIGTERM');await new Promise(r=>{if(chrome.exitCode!==null)r();else{chrome.once('exit',r);setTimeout(r,3000);}});await rm(dir,{recursive:true,force:true,maxRetries:3});}
