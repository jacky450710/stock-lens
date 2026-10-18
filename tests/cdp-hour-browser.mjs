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
 const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error('Preview JS exception');return r.result.value;};
 const wait=expression=>evaluate(`new Promise((resolve,reject)=>{let n=0;const poll=()=>{if(${expression})return resolve(true);if(++n>100)return reject(Error('UI timeout'));setTimeout(poll,20)};poll()})`);
 await send('Network.enable');await send('Network.setBlockedURLs',{urls:['http://*','https://*','ws://*','wss://*']});await send('Runtime.enable');await send('Page.enable');
 const {frameTree}=await send('Page.getFrameTree');
 await send('Page.setDocumentContent',{frameId:frameTree.frame.id,html:await readFile(resolve('tools/cdp-hour-v1-preview.html'),'utf8')});
 await wait(`document.querySelector('.cdp-hour-summary')?.dataset.state==='strong'`);
 const results=[];
 for(const width of [390,430])for(const theme of ['dark','light']){
  await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});
  await evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
  assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
  for(const [label,state] of [['強多共振','strong'],['偏多觀察','bull'],['偏空觀察','bear'],['訊號矛盾','neutral'],['資料不可用','neutral'],['日期不同','neutral'],['最近有效快取','neutral']]){
   await evaluate(`Array.from(document.querySelectorAll('.preview-controls button')).find(b=>b.textContent===${JSON.stringify(label)}).click()`);
   await wait(`document.querySelector('.cdp-hour-summary').dataset.state===${JSON.stringify(state)}`);
   await evaluate(`document.querySelector('.cdp-hour-summary details').open=true`);
   assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
   assert.equal(await evaluate(`Array.from(document.querySelectorAll('.cdp-hour-summary dd')).every(e=>e.getBoundingClientRect().right<=innerWidth)`),true);
   assert.equal(await evaluate(`document.querySelectorAll('.cdp-hour-levels dd').length`),5);
  }
  results.push({width,theme,scenarios:7,overflow:false});
 }
 await evaluate(`document.querySelector('.cdp-hour-summary details').open=false;document.querySelector('.cdp-hour-summary summary').click()`);
 assert.equal(await evaluate(`document.querySelector('.cdp-hour-summary details').open`),true);
 assert.equal(exceptions,0);assert.deepEqual(requests.filter(x=>/^https?:|^wss?:/.test(x)),[]);
 console.log(JSON.stringify({browser:'Chromium, offline in-memory HTML',results,accordion:'pass',externalRequests:0,scriptExceptions:0,realMarketData:false}));
}finally{chrome.kill('SIGTERM');await new Promise(r=>{if(chrome.exitCode!==null)r();else{chrome.once('exit',r);setTimeout(r,3000);}});await rm(dir,{recursive:true,force:true,maxRetries:3});}
