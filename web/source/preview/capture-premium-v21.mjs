import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
const fixture=JSON.parse(readFileSync('preview/fixture.json','utf8')),html=readFileSync('preview/production-ui.html','utf8');
const folder='/workspace/work/premium-v21/screenshots/';mkdirSync(folder,{recursive:true});
const chrome=spawn('chromium',['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--hide-scrollbars','--remote-debugging-port=9462','--user-data-dir=/workspace/work/premium-themes/chrome-'+Date.now(),'about:blank'],{stdio:'ignore'});
const pause=ms=>new Promise(r=>setTimeout(r,ms));let ws,mode='unlocked',signedIn=false,loadEpoch=0;const checks=[],errors=[],apis=[];
const member={id:'qa-local',email:'preview@example.test',role:'admin',status:'trial',quota:5,credits:5,used:0,remaining:5,canAnalyze:true,verified:0,analysis_count:0,opens_count:1,expires_at:0};
async function until(fn,label){for(let i=0;i<120;i++){if(await fn())return;await pause(150)}throw Error(label+' '+JSON.stringify(errors.slice(0,3)))}
try{
 let targets;await until(async()=>{try{targets=await(await fetch('http://localhost:9462/json/list')).json();return targets.length}catch{return false}},'Chromium');
 ws=new WebSocket(targets[0].webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));let sequence=0;const pending=new Map();
 const command=(method,params={})=>new Promise((r,j)=>{const id=++sequence;pending.set(id,{r,j});ws.send(JSON.stringify({id,method,params}))});
 ws.addEventListener('message',async e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.j(Error(JSON.stringify(m.error))):p.r(m.result)}else if(m.method==='Page.loadEventFired'){loadEpoch++}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);else if(m.method==='Fetch.requestPaused'){
  const {requestId,request,resourceType}=m.params,u=new URL(request.url);let body={},code=200;
  if(resourceType==='Document'&&['/','/account','/admin'].includes(u.pathname)){
   await command('Fetch.continueRequest',{requestId,url:'http://127.0.0.1:8910/preview/production-ui.html'});return;
  }
  if(!u.pathname.startsWith('/api/')){await command('Fetch.continueRequest',{requestId});return}
  apis.push({path:u.pathname,method:request.method});
  if(u.pathname==='/api/mode')body={mode:mode==='unlocked'?'unlocked':signedIn?'admin':'unauthorized'};
  else if(u.pathname==='/api/member'){
   if(request.method==='POST'){const b=JSON.parse(request.postData||'{}');signedIn=b.action!=='logout';body=b.action==='logout'?{ok:true}:{member};}
   else if(!signedIn){code=401;body={error:'請先登入或建立帳號'}}else body={member,recent:[],locked:true,verificationAvailable:false};
  }else if(u.pathname==='/api/admin/members')body={members:[member],actions:[]};
  else if(u.pathname==='/api/stock'||u.pathname==='/api/stock-summary'){const id=u.searchParams.get('id')||JSON.parse(request.postData||'{}').id||'2330';body={...structuredClone(fixture.data),id,name:id==='2303'?'聯電':'台積電',checkedAt:'2026-10-07T01:00:00Z',fetchedAt:'2026-10-07T01:00:00Z'};}
  else if(u.pathname==='/api/peer-pe')body=fixture.peer;
  else if(u.pathname==='/api/stock-news')body=fixture.data.newsSnapshot||{news:[]};
  else if(u.pathname==='/api/quote'){const b=fixture.data.bars.at(-1);body={...b,id:u.searchParams.get('id')||'2330',symbol:u.searchParams.get('id')||'2330',price:b.close,canonical:true,tradeDate:b.date,market:'上市',source:b.source};}
  else if(u.pathname==='/api/search')body=[{id:'2330',name:'台積電',market:'上市'},{id:'2303',name:'聯電',market:'上市'}];
  else body={rows:[],funds:[],news:[],sectors:[],status:'unavailable',dataDate:null};
  await command('Fetch.fulfillRequest',{requestId,responseCode:code,responseHeaders:[{name:'Content-Type',value:'application/json'}],body:Buffer.from(JSON.stringify(body)).toString('base64')}).catch(e=>{if(!e.message.includes('Invalid InterceptionId'))errors.push(e.message)});
 }});
 const evaluate=async code=>{const r=await command('Runtime.evaluate',{expression:'(()=>{'+code+'})()',returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value};
 const shot=async name=>{const r=await command('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(folder+name,Buffer.from(r.data,'base64'))};
 const navigate=async qa=>{const epoch=loadEpoch;await command('Page.navigate',{url:'http://127.0.0.1:8910/preview/production-ui.html?stock=2330'+(qa?'&qa='+qa:'')});await until(()=>loadEpoch>epoch,'page navigation')};
 const theme=()=>evaluate('return document.documentElement.dataset.theme');
 const setTheme=async wanted=>{if(await theme()!==wanted)await evaluate("document.querySelector('[data-premium-theme-toggle]').click();return true");await until(async()=>await theme()===wanted,'theme '+wanted);await pause(80)};
 const notice=()=>evaluate("if(!document.getElementById('qa-notice')){let n=document.createElement('p');n.id='qa-notice';n.textContent='本地合成驗收資料 · 非正式行情／會員';n.style.cssText='font-size:14px;padding:8px;color:var(--mm-secondary)';(document.querySelector('.premium-quote')||document.querySelector('.member-card')).before(n)}return true");
 const bounds=async width=>{const b=await evaluate("return {page:document.documentElement.scrollWidth,width:innerWidth,boxes:Array.from(document.querySelectorAll('.premium-step,.premium-card,.auth-card,.admin-member,.visual-tooltip,.stock-detail-tabs')).filter(e=>e.getBoundingClientRect().width>0).map(e=>({cls:e.className,left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right}))}");assert.ok(b.page<=width+1,JSON.stringify(b));assert.ok(b.boxes.every(x=>x.left>=-1&&x.right<=width+1),JSON.stringify(b));};
 await command('Page.enable');await command('Runtime.enable');await command('Network.enable');await command('Fetch.enable',{patterns:[{urlPattern:'http://127.0.0.1:8910/*',requestStage:'Request'}]});
 let qaScript=await command('Page.addScriptToEvaluateOnNewDocument',{source:"window.__PREMIUM_UI_QA_MODE=null;"});

 for(const site of ['unlocked','locked']){
 mode=site;signedIn=true;
 await command('Page.removeScriptToEvaluateOnNewDocument',{identifier:qaScript.identifier});qaScript=await command('Page.addScriptToEvaluateOnNewDocument',{source:site==='locked'?"window.__PREMIUM_UI_QA_MODE='locked';":"window.__PREMIUM_UI_QA_MODE=null;"});
 for(const width of [390,430]){
 await command('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});await command('Emulation.setTouchEmulationEnabled',{enabled:true});
 await navigate(site==='locked'?'locked':'');await until(()=>evaluate("return document.querySelectorAll('.premium-step').length===7&&document.querySelector('.premium-quote-price strong')?.textContent!=='—'"),'stock UI');await pause(300);
 assert.deepEqual(await evaluate("return Array.from(document.querySelectorAll('.stock-detail-tabs [role=tab]')).map(e=>e.id)"),['chips','technical','fundamentals','overview','decision'].map(id=>'stock-tab-'+id));checks.push(site+' '+width+' stable tab order');
 for(const appearance of ['light','dark']){
 await setTheme(appearance);await notice();
 await evaluate("document.getElementById('stock-tab-overview').click();return true");await pause(100);
 const beforeApis=apis.length,prices=await evaluate("return document.querySelector('.premium-quote-price').textContent");
 for(const tab of ['chips','technical','fundamentals','overview','decision']){
 await evaluate("document.getElementById('stock-tab-"+tab+"').click();document.getElementById('stock-tabs-anchor').scrollIntoView({block:'start',behavior:'instant'});return true");await pause(100);await bounds(width);
 const b=await evaluate("return {hidden:document.getElementById('stock-panel-"+tab+"').hidden,top:document.querySelector('.stock-detail-tabs').getBoundingClientRect().top,height:document.querySelector('.stock-detail-tabs').getBoundingClientRect().height}");assert.equal(b.hidden,false);assert.ok(Math.abs(b.top)<3);assert.ok(b.height>=44);checks.push(site+' '+width+' '+appearance+' '+tab+' visible / bounded / sticky');
 }
 assert.equal(apis.length,beforeApis,'tab switches do not refetch');assert.equal(await evaluate("return document.querySelector('.premium-quote-price').textContent"),prices);checks.push(site+' '+width+' '+appearance+' no refetch / no price mutation');
 await evaluate("document.getElementById('stock-tab-overview').click();return true");await pause(100);
 assert.equal(await evaluate("return document.querySelector('#stock-panel-overview .decision-overview')===null"),true);
 for(const key of ['industry','revenue','valuation','institutional','etf','technical','risk']){
 await evaluate("document.querySelector('[data-node="+key+"]').click();return true");await pause(70);
 assert.equal(await evaluate("return document.getElementById('premium-step-evidence').hidden"),false);
 assert.ok(await evaluate("return document.querySelector('.premium-aspect-conclusion').textContent.length>0"));
 await evaluate("document.querySelector('#premium-step-evidence details').open=true;return true");await pause(70);await bounds(width);
 assert.ok(await evaluate("return document.querySelector('#premium-step-evidence .premium-assessment-depth').textContent.length>document.querySelector('.premium-aspect-conclusion').textContent.length"));
 await evaluate("document.querySelector('#premium-step-evidence details').open=false;document.querySelector('[aria-label=收合評估依據]').click();return true");
 }
 checks.push(site+' '+width+' '+appearance+' seven distinct summary / detail layers');
 await evaluate("document.querySelector('[data-node=valuation]').click();return true");await pause(70);
 await evaluate("document.querySelector('#premium-step-evidence .premium-decision-link').click();return true");await pause(120);
 assert.equal(await evaluate("return document.getElementById('stock-tab-decision').getAttribute('aria-selected')"),'true');assert.equal(await evaluate("return document.getElementById('premium-decision-valuation').open"),true);await bounds(width);checks.push(site+' '+width+' '+appearance+' targeted decision navigation');
 await evaluate("document.getElementById('stock-tab-overview').click();document.querySelector('.premium-quote').scrollIntoView({block:'start',behavior:'instant'});return true");await pause(70);await shot('premium-v21-'+site+'-'+appearance+'-'+width+'.png');
 if(site==='unlocked'&&width===390){await evaluate("document.getElementById('premium-step-evidence').scrollIntoView({block:'start',behavior:'instant'});document.querySelector('#premium-step-evidence details').open=true;return true");await pause(80);await shot('premium-v21-expanded-'+appearance+'.png');await evaluate("document.querySelector('#premium-step-evidence details').open=false;return true");}
 await evaluate("document.getElementById('stock-tab-chips').focus();document.getElementById('stock-tab-chips').dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}));return true");await pause(80);assert.equal(await evaluate("return document.activeElement.id"),'stock-tab-decision');checks.push(site+' '+width+' '+appearance+' keyboard End = decision');
 }
 }}
 assert.equal(errors.length,0,JSON.stringify(errors));writeFileSync(folder+'v21-report.json',JSON.stringify({checks:checks.length,results:checks,errors,fixtureDisclosure:'Synthetic local QA, not production market data'},null,2));console.log(JSON.stringify({checks:checks.length,errors:errors.length}));
}finally{ws?.close();chrome.kill();}
