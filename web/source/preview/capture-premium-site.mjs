import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
const fixture=JSON.parse(readFileSync('preview/fixture.json','utf8'));
const folder='/workspace/work/premium-deploy/screenshots/';mkdirSync(folder,{recursive:true});
const port=9460,chrome=spawn('chromium',['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--hide-scrollbars','--remote-debugging-port='+port,'--user-data-dir=/workspace/work/premium-deploy/chrome-'+Date.now(),'about:blank'],{stdio:'ignore'});
const pause=ms=>new Promise(r=>setTimeout(r,ms));let ws;const checks=[],errors=[],apis=[],networkFailures=[];
async function until(fn,label){for(let i=0;i<120;i++){if(await fn())return;await pause(150)}throw Error(label+' '+JSON.stringify(errors))}
try{
 let targets;await until(async()=>{try{targets=await(await fetch('http://localhost:'+port+'/json/list')).json();return targets.length}catch{return false}},'Chromium start');
 ws=new WebSocket(targets[0].webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));let sequence=0;const pending=new Map();
 const command=(method,params={})=>new Promise((r,j)=>{const id=++sequence;pending.set(id,{r,j});ws.send(JSON.stringify({id,method,params}))});
 ws.addEventListener('message',async e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.j(Error(JSON.stringify(m.error))):p.r(m.result)}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);else if(m.method==='Network.loadingFailed')networkFailures.push(m.params);else if(m.method==='Fetch.requestPaused'){
  const {requestId,request}=m.params,u=new URL(request.url);apis.push(u.pathname);let body={};
  if(u.pathname==='/api/mode')body={mode:'unlocked'};
  else if(u.pathname==='/api/stock'||u.pathname==='/api/stock-summary')body={...structuredClone(fixture.data),checkedAt:'2026-10-07T01:00:00Z',fetchedAt:'2026-10-07T01:00:00Z'};
  else if(u.pathname==='/api/peer-pe')body=fixture.peer;
  else if(u.pathname==='/api/stock-news')body=fixture.data.newsSnapshot||{news:[]};
  else if(u.pathname==='/api/quote'){const b=fixture.data.bars.at(-1);body={...b,id:fixture.data.id,symbol:fixture.data.id,price:b.close,canonical:true,tradeDate:b.date,market:'上市',source:b.source};}
  else if(u.pathname==='/api/search')body=[{id:'2330',name:'台積電',market:'上市'}];
  else body={rows:[],funds:[],news:[],sectors:[],status:'unavailable',dataDate:null};
  await command('Fetch.fulfillRequest',{requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'application/json'}],body:Buffer.from(JSON.stringify(body)).toString('base64')}).catch(error=>{if(!error.message.includes('Invalid InterceptionId'))errors.push('fixture interception: '+error.message)});
 }});
 const evaluate=async code=>{const r=await command('Runtime.evaluate',{expression:'(()=>{'+code+'})()',returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value};
 const shot=async name=>{const r=await command('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(folder+name,Buffer.from(r.data,'base64'))};
 await command('Page.enable');await command('Runtime.enable');await command('Network.enable');await command('Fetch.enable',{patterns:[{urlPattern:'*/api/*',requestStage:'Request'}]});
 for(const width of [390,430]){
  await command('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});await command('Emulation.setTouchEmulationEnabled',{enabled:true});
  await command('Page.navigate',{url:'http://127.0.0.1:8910/preview/production-ui.html?stock=2330'});await until(()=>evaluate("return document.querySelectorAll('.premium-step').length===7&&document.querySelector('.premium-quote-price strong')?.textContent!=='—'"),'full production app');
  await evaluate("let n=document.createElement('div');n.id='qa-notice';n.textContent='手機排版驗收 · 本地合成資料，非正式行情';n.style.cssText='font-size:14px;padding:8px;color:#AFC0D5';document.querySelector('.premium-quote').before(n);return true");
  await pause(400);const watchBefore=await evaluate("return JSON.parse(localStorage.getItem('stock-lens-watch')||'[]').includes('2330')");await evaluate("document.querySelector('.premium-star').click();return true");await pause(100);assert.notEqual(await evaluate("return JSON.parse(localStorage.getItem('stock-lens-watch')||'[]').includes('2330')"),watchBefore,'Hero writes real watchlist');checks.push(width+' real watchlist action');
  for(const tab of ['overview','chips','technical','decision','fundamentals']){
   await evaluate("document.getElementById('stock-tab-"+tab+"').click();document.getElementById('stock-tabs-anchor').scrollIntoView({behavior:'instant',block:'start'});return true");await pause(200);
   const b=await evaluate("const p=document.getElementById('stock-panel-"+tab+"'),tabs=document.querySelector('.stock-detail-tabs').getBoundingClientRect();return {page:document.documentElement.scrollWidth,width:innerWidth,hidden:p.hidden,tabTop:tabs.top,panelTop:p.getBoundingClientRect().top,tabBottom:tabs.bottom,boxes:Array.from(p.querySelectorAll('.premium-step,.panel,.premium-card,svg:not(.candles),.visual-tooltip,.price-chart-scroll')).filter(e=>e.getBoundingClientRect().width>0).map(e=>({cls:e.getAttribute('class'),left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right}))}");
   assert.equal(b.hidden,false);assert.ok(b.page<=width+1,JSON.stringify({tab,width,...b}));assert.ok(b.boxes.every(x=>x.left>=-1&&x.right<=width+1),JSON.stringify({tab,width,...b}));assert.ok(Math.abs(b.tabTop)<3,JSON.stringify({tab,width,...b}));assert.ok(b.panelTop>=b.tabBottom-1);
   checks.push(width+' '+tab+' responsive/sticky/visible');
  }
  await evaluate("document.getElementById('stock-tab-overview').click();document.querySelector('.premium-quote').scrollIntoView({behavior:'instant',block:'start'});return true");await pause(150);await shot('premium-site-overview-'+width+'.png');
  await evaluate("document.querySelector('[data-node=institutional]').click();document.querySelector('.premium-seven').scrollIntoView({behavior:'instant',block:'start'});return true");await pause(100);assert.equal(await evaluate("return document.getElementById('premium-step-evidence').hidden"),false);await shot('premium-site-seven-'+width+'.png');
  await evaluate("document.getElementById('stock-tab-chips').click();document.getElementById('stock-tabs-anchor').scrollIntoView({behavior:'instant',block:'start'});return true");await pause(120);assert.ok(await evaluate("return document.querySelector('.institutional-visual rect')!==null"));await shot('premium-site-capital-'+width+'.png');
  await evaluate("document.getElementById('stock-tab-decision').click();document.querySelector('.premium-f1').scrollIntoView({behavior:'instant',block:'start'});return true");await pause(120);assert.equal(await evaluate("return document.querySelectorAll('.premium-race-car [data-wheel]').length"),4);await shot('premium-site-f1-'+width+'.png');
  await evaluate("document.getElementById('stock-tab-fundamentals').click();document.querySelector('.revenue-visual').scrollIntoView({behavior:'instant',block:'start'});return true");await pause(120);assert.ok(await evaluate("return document.querySelector('.revenue-visual rect')!==null&&document.querySelector('[data-pe]')!==null"));await shot('premium-site-fundamentals-'+width+'.png');
  await evaluate("window.scrollTo(0,document.documentElement.scrollHeight);return true");await pause(100);const bottom=await evaluate("return {footer:document.querySelector('.stock-disclaimer').getBoundingClientRect().bottom,nav:document.querySelector('.mobile-dock').getBoundingClientRect().top}");assert.ok(bottom.footer<=bottom.nav+1,JSON.stringify(bottom));checks.push(width+' bottom clearance, node interaction, four-wheel F1, real production component charts');
 }
 assert.deepEqual(errors,[]);const report={checks,passed:checks.length,browserErrors:errors,apiPaths:[...new Set(apis)],dataMode:'browser-intercepted local synthetic fixture for UI QA ONLY; deployed graph contains no fixture'};writeFileSync(folder+'report.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{ws?.close();chrome.kill('SIGTERM')}
