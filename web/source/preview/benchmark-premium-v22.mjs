import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
const fixture=JSON.parse(readFileSync('preview/fixture.json','utf8')),html=readFileSync('preview/production-ui.html','utf8');
const folder='/workspace/work/premium-v22/';mkdirSync(folder,{recursive:true});
const chrome=spawn('chromium',['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--hide-scrollbars','--remote-debugging-port=9464','--user-data-dir=/workspace/work/premium-themes/chrome-'+Date.now(),'about:blank'],{stdio:'ignore'});
const pause=ms=>new Promise(r=>setTimeout(r,ms));let ws,mode='unlocked',signedIn=false,loadEpoch=0;const checks=[],errors=[],apis=[];
const member={id:'qa-local',email:'preview@example.test',role:'admin',status:'trial',quota:5,credits:5,used:0,remaining:5,canAnalyze:true,verified:0,analysis_count:0,opens_count:1,expires_at:0};
async function until(fn,label){for(let i=0;i<120;i++){if(await fn())return;await pause(150)}throw Error(label+' '+JSON.stringify(errors.slice(0,3)))}
try{
 let targets;await until(async()=>{try{targets=await(await fetch('http://localhost:9464/json/list')).json();return targets.length}catch{return false}},'Chromium');
 ws=new WebSocket(targets[0].webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));let sequence=0;const pending=new Map();
 const command=(method,params={})=>new Promise((r,j)=>{const id=++sequence;pending.set(id,{r,j});ws.send(JSON.stringify({id,method,params}))});
 ws.addEventListener('message',async e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.j(Error(JSON.stringify(m.error))):p.r(m.result)}else if(m.method==='Page.loadEventFired'){loadEpoch++}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);else if(m.method==='Fetch.requestPaused'){
  const {requestId,request,resourceType}=m.params,u=new URL(request.url);let body={},code=200;
  if(resourceType==='Document'&&['/','/account','/admin'].includes(u.pathname)){
   await command('Fetch.continueRequest',{requestId,url:'http://127.0.0.1:8910/preview/production-ui.html'});return;
  }
  if(!u.pathname.startsWith('/api/')){await command('Fetch.continueRequest',{requestId});return}
  apis.push({path:u.pathname,method:request.method,id:u.searchParams.get('id'),at:Date.now()});await pause(u.pathname==='/api/stock'?350:200);
  if(u.pathname==='/api/mode')body={mode:mode==='unlocked'?'unlocked':signedIn?'admin':'unauthorized'};
  else if(u.pathname==='/api/member'){
   if(request.method==='POST'){const b=JSON.parse(request.postData||'{}');signedIn=b.action!=='logout';body=b.action==='logout'?{ok:true}:{member};}
   else if(!signedIn){code=401;body={error:'請先登入或建立帳號'}}else body={member,recent:[],locked:true,verificationAvailable:false};
  }else if(u.pathname==='/api/admin/members')body={members:[member],actions:[]};
  else if(u.pathname==='/api/stock'||u.pathname==='/api/stock-summary'){const id=u.searchParams.get('id')||JSON.parse(request.postData||'{}').id||'2330';body={...JSON.parse(JSON.stringify(fixture.data).replaceAll('2330',id)),id,fullName:id,aliases:[],name:({'1303':'南亞','2330':'台積電','2454':'聯發科','2303':'聯電','2313':'華通'})[id]||'台積電',checkedAt:'2026-10-07T01:00:00Z',fetchedAt:'2026-10-07T01:00:00Z'};}
  else if(u.pathname==='/api/peer-pe')body=fixture.peer;
  else if(u.pathname==='/api/stock-news')body=fixture.data.newsSnapshot||{news:[]};
  else if(u.pathname==='/api/quote'){const b=fixture.data.bars.at(-1);body={...b,id:u.searchParams.get('id')||'2330',symbol:u.searchParams.get('id')||'2330',price:b.close,canonical:true,tradeDate:b.date,market:'上市',source:b.source};}
  else if(u.pathname==='/api/search')body={stocks:['1303','2330','2454','2303','2313'].map(id=>({id,fullName:id,aliases:[],name:({'1303':'南亞','2330':'台積電','2454':'聯發科','2303':'聯電','2313':'華通'})[id],market:'上市'}))};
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

 const stage=process.argv[2]||'before',results=[];
 await command('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 for(const id of ['1303','2330','2454','2303','2313']){
  const epoch=loadEpoch,start=Date.now(),apiStart=apis.length;
  await command('Page.navigate',{url:'http://127.0.0.1:8910/preview/production-ui.html?stock='+id+'&detailTab=chips'});
  await until(()=>loadEpoch>epoch,'navigation');
  await until(()=>evaluate("return document.querySelector('.premium-quote-price strong')?.textContent&&!document.querySelector('.premium-quote-price strong').textContent.includes('—')"),'quote');
  const coldQuote=Date.now()-start;
  await until(()=>evaluate("return !!(document.querySelector('#stock-panel-chips .flow-panel')||document.querySelector('#stock-panel-chips .midnight-institutional svg'))"),'chips');
  const coldTab=Date.now()-start;
  await evaluate("document.getElementById('stock-tab-technical').click();return true");
  await until(()=>evaluate("return !!document.querySelector('#stock-panel-technical .price-chart-scroll svg')"),'chart');
  const chart=Date.now()-start;
  await pause(800);
  const tabStart=Date.now();await evaluate("document.getElementById('stock-tab-chips').click();document.getElementById('stock-tab-technical').click();return true");
  await until(()=>evaluate("return document.getElementById('stock-tab-technical').getAttribute('aria-selected')==='true'"),'loaded tab');
  const tabSwitch=Date.now()-tabStart;
  const warmStart=Date.now(),warmEpoch=loadEpoch;
  await command('Page.navigate',{url:'http://127.0.0.1:8910/preview/production-ui.html?stock='+id+'&detailTab=chips'});
  await until(()=>loadEpoch>warmEpoch,'warm navigation');
  await until(()=>evaluate("return document.querySelector('.premium-quote-price strong')?.textContent&&!document.querySelector('.premium-quote-price strong').textContent.includes('—')"),'warm quote');
  const warmQuote=Date.now()-warmStart;
  await pause(600);const calls=apis.slice(apiStart).filter(x=>x.id===id),duplicates=calls.filter((x,i)=>calls.slice(0,i).some(y=>y.path===x.path&&y.method===x.method&&x.at-y.at<150)).length;
  results.push({id,coldQuote,coldTab,chart,tabSwitch,warmQuote,duplicates});
 }
 const percentile=(values,p)=>values.sort((a,b)=>a-b)[Math.ceil(p*values.length)-1];
 const metrics=Object.fromEntries(['coldQuote','coldTab','chart','tabSwitch','warmQuote','duplicates'].map(k=>[k,{p50:percentile(results.map(r=>r[k]),.5),p95:percentile(results.map(r=>r[k]),.95)}]));
 writeFileSync(folder+'performance-'+stage+'.json',JSON.stringify({stage,conditions:'Local Chromium 390px, five control stocks, cold/warm document navigation, synthetic disclosed fixture, 350ms stock / 200ms summary and secondary latency; not production measurement',results,metrics,errors},null,2));console.log(JSON.stringify({stage,metrics,errors}));
}catch(e){console.error(JSON.stringify({error:String(e),errors}));throw e;}finally{ws?.close();chrome.kill();}
