import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const base='http://127.0.0.1:8910/preview/',debug=9270,folder=fileURLToPath(new URL('./screenshots/',import.meta.url));
mkdirSync(folder,{recursive:true});
const chrome=spawn('chromium',['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--hide-scrollbars','--no-first-run','--remote-debugging-port='+debug,'--user-data-dir=/workspace/work/premium-preview-chrome-'+Date.now(),'about:blank'],{stdio:'ignore'});
let ws;const checks=[],screenshots=[],errors=[],apiRequests=[];
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(fn,label){for(let i=0;i<100;i++){if(await fn())return;await pause(100)}throw Error('Timed out: '+label)}
try{
 let targets;await wait(async()=>{try{targets=await(await fetch('http://localhost:'+debug+'/json/list')).json();return targets.length>0}catch{return false}},'Chromium');
 ws=new WebSocket(targets[0].webSocketDebuggerUrl);await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true})});let sequence=0;const pending=new Map();
 const command=(method,params={})=>new Promise((r,j)=>{const id=++sequence;pending.set(id,{r,j});ws.send(JSON.stringify({id,method,params}))});
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.j(Error(JSON.stringify(m.error))):p.r(m.result)}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text+' '+(m.params.exceptionDetails.exception?.description||''));else if(m.method==='Network.requestWillBeSent'&&m.params.request.url.includes('/api/'))apiRequests.push(m.params.request.url)});
 const evaluate=async expression=>{const r=await command('Runtime.evaluate',{expression:'(()=>{'+expression+'})()',returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value};
 await command('Page.enable');await command('Runtime.enable');await command('Network.enable');
 const viewport=async(width,height=844)=>{await command('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});await command('Emulation.setTouchEmulationEnabled',{enabled:true});await pause(150)};
 const select=async tab=>{await evaluate("document.getElementById('premium-tab-"+tab+"').click();return true");await pause(200)};
 const shot=async(name)=>{const r=await command('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(folder+name,Buffer.from(r.data,'base64'));const dimensions=await evaluate('return {width:innerWidth,height:innerHeight}');screenshots.push({name,...dimensions});};
 for(const width of [390,430]){
  await viewport(width);await command('Page.navigate',{url:base});await wait(()=>evaluate("return document.querySelectorAll('.premium-step').length===7&&!!document.querySelector('.institutional-visual rect')"),'real React preview charts');
  assert.equal(await evaluate('return document.documentElement.dataset.theme'),'dark');
  assert.ok(await evaluate("return document.body.innerText.includes('本地合成預覽資料')"));
  assert.equal(await evaluate("return /\\b(pass|watch|fail|unavailable)\\b/.test(document.body.innerText)"),false);
  assert.equal(await evaluate('return document.querySelectorAll("details[open]").length'),0);
  const names=await evaluate("return Array.from(document.querySelectorAll('.premium-step b')).map(e=>e.textContent)");assert.deepEqual(names,['產業','營收','估值','法人','ETF','技術','風險']);
  for(const tab of ['overview','chips','technical','decision','fundamentals']){
   await select(tab);
   const b=await evaluate("const selectors=['.premium-stock-heading h1','.premium-tabs','.premium-step','.visual-tooltip','.panel','.premium-card','.f1-checkpoint-labels>div'];const boxes=selectors.flatMap(s=>Array.from(document.querySelectorAll(s))).filter(e=>e.getBoundingClientRect().width>0).map(e=>{const r=e.getBoundingClientRect();return {name:e.className,left:r.left,right:r.right,width:e.scrollWidth,box:e.clientWidth}});return {page:document.documentElement.scrollWidth,width:innerWidth,boxes,tabs:document.querySelector('.premium-tabs').getBoundingClientRect().top,tabBottom:document.querySelector('.premium-tabs').getBoundingClientRect().bottom,contentTop:document.querySelector('[role=tabpanel]:not([hidden])').firstElementChild.getBoundingClientRect().top}");
   assert.ok(b.page<=width+1,JSON.stringify(b));assert.ok(b.boxes.every(e=>e.left>=-1&&e.right<=width+1),JSON.stringify(b.boxes));assert.ok(Math.abs(b.tabs)<2,'tabs sticky below scroll '+JSON.stringify({width,tab,top:b.tabs}));assert.ok(b.contentTop>=b.tabBottom-1,'tab starts below sticky controls '+JSON.stringify(b));
   assert.ok(await evaluate("return Array.from(document.querySelectorAll('.premium-step-status')).filter(e=>e.getBoundingClientRect().width>0).every(e=>e.scrollWidth<=e.clientWidth+1)"),'node Chinese status does not clip');
   await evaluate('window.scrollTo(0,document.documentElement.scrollHeight);return true');await pause(80);
   const bottom=await evaluate("const note=document.querySelector('.premium-disclaimer').getBoundingClientRect(),dock=document.querySelector('.premium-dock').getBoundingClientRect();return {bottom:note.bottom,nav:dock.top}");assert.ok(bottom.bottom<=bottom.nav+1,JSON.stringify(bottom));
   checks.push(width+' '+tab+' no horizontal overflow, bounded labels, sticky tabs and bottom clearance');
  }
  await select('overview');await evaluate('window.scrollTo(0,0);return true');await pause(150);await shot(width===390?'premium-overview-390.png':'premium-overview-430.png');
  await evaluate("document.querySelector('[data-node=institutional]').click();return true");assert.ok(await evaluate("return !!document.getElementById('premium-step-evidence')&&document.querySelector('[data-node=institutional]').getAttribute('aria-expanded')==='true'"));checks.push(width+' seven-step expands Chinese evidence');
  if(width===390){await evaluate("document.querySelector('.premium-seven').scrollIntoView({block:'start'});window.scrollBy(0,-72);return true");await pause(150);await shot('premium-seven-steps-expanded.png')}
  await evaluate("document.querySelector('[aria-label=\"收合評估依據\"]').click();return true");assert.equal(await evaluate("return !!document.getElementById('premium-step-evidence')"),false);checks.push(width+' seven-step collapses evidence');
  await select('chips');await evaluate("Array.from(document.querySelectorAll('.institutional-visual .visual-ranges button')).find(b=>b.textContent==='10日').click();return true");await pause(150);assert.equal(await evaluate("return document.querySelectorAll('.institutional-visual rect[data-series]').length"),30);
  const signs=await evaluate("return Array.from(document.querySelectorAll('.institutional-visual rect')).map(r=>Number(r.dataset.value))");assert.ok(signs.some(n=>n>0)&&signs.some(n=>n<0));
  await evaluate("const s=document.querySelector('.institutional-visual svg'),r=s.getBoundingClientRect();s.dispatchEvent(new PointerEvent('pointerdown',{clientX:r.left+r.width*.66,clientY:r.top+90,bubbles:true,pointerType:'touch'}));return true");assert.ok(await evaluate("return document.querySelector('.institutional-visual .visual-tooltip').textContent.includes('張')"));checks.push(width+' positive/negative institutional bars and tap tooltip');if(width===390)await shot('premium-capital-flow.png');
  await select('fundamentals');assert.equal(await evaluate("return document.querySelectorAll('.revenue-visual rect').length"),6);assert.ok(await evaluate("return document.querySelector('.pe-current-marker').dataset.pe==='20'"));checks.push(width+' real revenue and peer-PE mapping');
  if(width===390){await viewport(390,1050);await select('fundamentals');await shot('premium-fundamentals.png');await viewport(390)}
  await select('decision');assert.equal(await evaluate("return document.querySelectorAll('.f1-checkpoint-labels strong').length"),5);assert.ok(await evaluate("return document.querySelector('.f1-current-state').textContent.includes('碰到')"));checks.push(width+' real five CDP prices and marker');if(width===390)await shot('premium-f1-cdp.png');
 }
 assert.equal(apiRequests.length,0,'preview must not call any market/auth/data API');assert.deepEqual(errors,[],'no browser errors');checks.push('no API calls or browser exceptions');
 writeFileSync(folder+'verification.json',JSON.stringify({base,source:'explicit local synthetic fixture, not current production market data',checks,screenshots,apiRequests,browserErrors:errors,productionD1Access:false,siteDeployments:false},null,2)+'\n');
 console.log(JSON.stringify({checks:checks.length,screenshots,apiCalls:apiRequests.length,browserErrors:errors.length}));
}finally{ws?.close();chrome.kill('SIGTERM')}
