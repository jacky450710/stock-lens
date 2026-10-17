// Same standalone HTML in a local in-memory document. Managed Chromium blocks
// file:// by administrator policy; do not bypass it or claim Safari/file QA.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const dir=await mkdtemp(join(tmpdir(),'fugle-offline-'));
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
 const evaluate=async expression=>{
  const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(r.exceptionDetails)throw Error('Local browser evaluation failed: '+(r.exceptionDetails.exception?.description||r.exceptionDetails.text));return r.result.value;
 };
 const wait=expression=>evaluate(`new Promise((resolve,reject)=>{let n=0;const poll=()=>{if(${expression})return resolve(true);if(++n>150)return reject(Error('Local UI timeout'));setTimeout(poll,20)};poll()})`);
 await send('Network.enable');await send('Network.setBlockedURLs',{urls:['http://*','https://*','ws://*','wss://*']});
 await send('Runtime.enable');await send('Page.enable');await send('Log.enable');
 const {frameTree}=await send('Page.getFrameTree');
 await send('Page.setDocumentContent',{frameId:frameTree.frame.id,html:await readFile(resolve('tools/fugle-2330-offline.html'),'utf8')});
 try{await wait(`document.querySelector('#source')?.textContent.includes('1274a372')`);}
 catch(e){throw Error(e.message+'; boot errors: '+JSON.stringify(browserErrors));}
 const rows=[];
 for(let d=1;d<=18;d++){
  const date=`2026-09-${String(d).padStart(2,'0')}`;
  if([0,6].includes(new Date(date+'T00:00:00Z').getUTCDay()))continue;
  for(let h=9;h<=13;h++)rows.push({date:`${date}T${h.toString().padStart(2,'0')}:00:00+08:00`,open:100,high:102,low:99,close:101,volume:12});
 }
 const fixture={symbol:'2330',exchange:'TWSE',timeframe:'60',type:'EQUITY',market:'TSE',data:rows.slice(0,60)};
 const good=join(dir,'synthetic-valid.json'),bad=join(dir,'synthetic-invalid.json');
 await writeFile(good,JSON.stringify(fixture));fixture.data[0].volume=-1;await writeFile(bad,JSON.stringify(fixture));
 async function select(path){
  const {root}=await send('DOM.getDocument');const {nodeId}=await send('DOM.querySelector',{nodeId:root.nodeId,selector:'#json-file'});
  await send('DOM.setFileInputFiles',{nodeId,files:[path]});
  await wait(`!!document.querySelector('#summary')`);
  return evaluate(`JSON.parse(document.querySelector('#summary').value)`);
 }
 const report=await select(good);assert.equal(report.engineAccepted,true);assert.equal(report.completedBarCount,60);assert.equal(report.ma60Finite,true);assert.equal(report.officialVolumeUnitVerified,false);
 assert.equal(report.lastEndTime.slice(11,16),'05:30');
 const widths=[];
 for(const width of [390,430])for(const theme of ['dark','light']){
  await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:theme}]});
  assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);widths.push({width,theme,overflow:false});
 }
 await evaluate(`document.querySelector('#clear').click()`);assert.equal(await evaluate(`!!document.querySelector('#summary')`),false);
 const rejected=await select(bad);assert.equal(rejected.engineAccepted,false);assert.equal(rejected.ma60Finite,false);assert.ok(rejected.errors.some(x=>x.code==='FUGLE_VOLUME_INVALID'));
 assert.equal(exceptions,0);assert.deepEqual(requests.filter(x=>/^https?:|^wss?:/.test(x)),[]);
 console.log(JSON.stringify({browser:'local Chromium in-memory document; not Safari',fileScheme:'blocked by managed policy; not bypassed',fileSelection:'pass',validSynthetic:'pass',invalidSynthetic:'pass',clear:'pass',networkRequests:0,scriptExceptions:exceptions,widths,realJsonValidated:false}));
}finally{
 chrome.kill('SIGTERM');await new Promise(r=>{if(chrome.exitCode!==null)r();else{chrome.once('exit',r);setTimeout(r,3000);}});
 await rm(dir,{recursive:true,force:true,maxRetries:3});
}
