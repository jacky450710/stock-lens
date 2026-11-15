import {loadTS} from '../tests/load-ts.mjs';
const {aggregateIntraday60}=await loadTS('lib/intraday-candles.ts');
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
const fixture=JSON.parse(readFileSync('preview/fixture.json','utf8')),html=readFileSync('preview/production-ui.html','utf8');
const folder='/workspace/work/premium-v22/';mkdirSync(folder,{recursive:true});
const chrome=spawn('chromium',['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--hide-scrollbars','--remote-debugging-port=9466','--user-data-dir=/workspace/work/premium-themes/chrome-'+Date.now(),'about:blank'],{stdio:'ignore'});
const pause=ms=>new Promise(r=>setTimeout(r,ms));let etfZero=false;let intradayFail=false;let ws,mode='unlocked',signedIn=false,loadEpoch=0;const checks=[],errors=[],apis=[];
const intradayFixture=(symbol)=>{const fine=fixture.data.bars.slice(-20).flatMap(day=>Array.from({length:54},(_,n)=>({symbol,startTime:new Date(Date.parse(day.date+'T09:00:00+08:00')+n*300000).toISOString(),open:day.open+n*.01,high:Math.max(day.open,day.close)+1+n*.01,low:Math.min(day.open,day.close)-1,close:day.close+n*.01,volume:1000+n,source:'本地合成分時驗收資料'})));const bars=aggregateIntraday60(fine,symbol,5,new Date('2026-10-08T08:00:00Z'));return {symbol,market:'上市',timezone:'Asia/Taipei',intervalMinutes:5,source:'本地合成分時驗收資料',bars,dataDate:bars.at(-1).tradeDate,validation:{valid:true,complete:true}};};
const etfFixture=(params)=>{const kind=params.get('kind')||'passive',code=params.get('etf')||'0050',currentDate='2026-10-06',previousDate='2026-10-05';const fund={etfCode:'0050',etfName:'元大台灣50',issuer:'元大投信',kind:'passive',canRank:true,completeness:'complete',dataDate:currentDate,previousDate};const active={...fund,etfCode:'00981A',etfName:'統一台股增長',kind:'active'};const funds=[fund,active];const rows=[{id:'2330',name:'台積電',currentShares:20001,previousShares:20000,sharesDelta:etfZero?0:1,currentWeight:55,previousWeight:54.9,weightDelta:.1,direction:etfZero?'unchanged':'buy',comparable:true,position:'existing'},{id:'2303',name:'聯電',currentShares:19000,previousShares:20000,sharesDelta:etfZero?0:-1000,currentWeight:5,previousWeight:5.1,weightDelta:-.1,direction:etfZero?'unchanged':'sell',comparable:true,position:'existing'},{id:'2317',name:'鴻海',currentShares:20000,previousShares:20000,sharesDelta:0,currentWeight:10,previousWeight:9.9,weightDelta:.1,direction:'unchanged',comparable:true,position:'existing'}];return {kind,allFunds:funds,coverage:{activeComplete:1,passiveComplete:1},selected:{fund:funds.find(f=>f.etfCode===code)||fund,currentCount:3,previousCount:3,expectedCount:3,currentHoldings:rows,previousDate,dataDate:currentDate,completeness:'complete',rows},aggregation:{included:2,activeIncluded:1,passiveIncluded:1,active:{buy:[],sell:[]},passive:{buy:[],sell:[]},resonance:{buy:[],sell:[]}},method:'本地合成資料，非正式 ETF 持股'};};
const member={id:'qa-local',email:'preview@example.test',role:'admin',status:'trial',quota:5,credits:5,used:0,remaining:5,canAnalyze:true,verified:0,analysis_count:0,opens_count:1,expires_at:0};
async function until(fn,label){for(let i=0;i<120;i++){if(await fn())return;await pause(150)}throw Error(label+' '+JSON.stringify(errors.slice(0,3)))}
try{
 let targets;await until(async()=>{try{targets=await(await fetch('http://localhost:9466/json/list')).json();return targets.length}catch{return false}},'Chromium');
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
  else if(u.pathname==='/api/etf-flow')body=etfFixture(u.searchParams);
  else if(u.pathname==='/api/intraday'){if(intradayFail){code=503;body={error:'目前無可驗證的 60 分鐘分時資料，請稍後重試。',bars:[]};}else body=intradayFixture(u.searchParams.get('id')||'2330');}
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

 const check=(label)=>checks.push(label);
 for(const site of [process.argv[2]||'unlocked']){
  mode=site;signedIn=true;
  await command('Page.removeScriptToEvaluateOnNewDocument',{identifier:qaScript.identifier});qaScript=await command('Page.addScriptToEvaluateOnNewDocument',{source:site==='locked'?"window.__PREMIUM_UI_QA_MODE='locked';":"window.__PREMIUM_UI_QA_MODE=null;"});
  for(const width of [Number(process.argv[3]||390)]){
   await command('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});await command('Emulation.setTouchEmulationEnabled',{enabled:true});
   await navigate(site==='locked'?'locked':'');await command('Emulation.setTouchEmulationEnabled',{enabled:false});await command('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});await until(()=>evaluate("return !!document.querySelector('#stock-panel-chips .midnight-institutional svg')"),'chips');await pause(400);
   for(const appearance of ['light','dark']){
    await setTheme(appearance);await notice();await bounds(width);check(site+' '+width+' '+appearance+' chips / ETF readable');
    const before=apis.filter(a=>a.path==='/api/stock'||a.path==='/api/stock-summary').length;
    for(const tab of ['technical','fundamentals','overview','decision','chips','technical']){await evaluate("document.getElementById('stock-tab-"+tab+"').click();return true");await pause(100);await bounds(width);}
    assert.equal(apis.filter(a=>a.path==='/api/stock'||a.path==='/api/stock-summary').length,before);check(site+' '+width+' '+appearance+' loaded tabs without full data refetch');
    await until(()=>evaluate("return !!document.querySelector('.candle-gesture-surface')"),'candles');
    const readView=()=>evaluate("const c=document.querySelector('.candle-gesture-surface');return {start:+c.dataset.viewportStart,count:+c.dataset.viewportCount}");
    const initial=await readView();await evaluate("Array.from(document.querySelectorAll('.chart-viewport-tools button')).find(e=>e.getAttribute('aria-label')==='放大 K 線').click();return true");await pause(80);assert.ok((await readView()).count<initial.count);check(site+' '+width+' '+appearance+' real viewport zoom');
    const box=await evaluate("document.querySelector('.candle-gesture-surface').scrollIntoView({block:'center',behavior:'instant'});const r=document.querySelector('.candle-gesture-surface').getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}");
    await evaluate("window.__pointerQA=[];for(const type of ['pointerdown','pointermove','pointerup','pointercancel','touchstart','touchmove','touchend'])document.addEventListener(type,e=>window.__pointerQA.push({type,id:e.pointerId,x:e.clientX,y:e.clientY,target:e.target.tagName,cls:e.target.getAttribute('class')}),true);return true");
    const mid={x:box.x+box.w*.5,y:box.y+box.h*.4},down=await readView();
    await command('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:mid.x,y:mid.y}]});
    for(let n=1;n<=5;n++){await command('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:mid.x+n*12,y:mid.y}]});await pause(35);}
    await command('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await pause(120);if(!((await readView()).start<down.start)){await shot('gesture-debug.png');console.log(JSON.stringify({site,width,appearance,viewport:await evaluate('return {width:innerWidth,scale:visualViewport.scale,left:visualViewport.offsetLeft,top:visualViewport.offsetTop,scroll:scrollY,hit:document.elementFromPoint('+mid.x+','+mid.y+')?.tagName}'),box,down,after:await readView(),events:await evaluate('return window.__pointerQA')}));}assert.ok((await readView()).start<down.start);check(site+' '+width+' '+appearance+' horizontal touch history pan');
    const pinchStart=await readView();await command('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{id:1,x:mid.x-35,y:mid.y},{id:2,x:mid.x+35,y:mid.y}]});
    for(let n=1;n<=4;n++){await command('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{id:1,x:mid.x-35-n*8,y:mid.y},{id:2,x:mid.x+35+n*8,y:mid.y}]});await pause(35);}
    await command('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await pause(100);assert.ok((await readView()).count<pinchStart.count);check(site+' '+width+' '+appearance+' two-finger zoom');
    await evaluate("Array.from(document.querySelectorAll('.chart-viewport-tools button')).find(b=>b.textContent==='重設').click();return true");await pause(80);assert.deepEqual(await readView(),initial);check(site+' '+width+' '+appearance+' viewport reset');
    await command('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:mid.x-20,y:mid.y}]});await command('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await pause(80);assert.ok((await evaluate("return document.querySelector('.candle-tooltip').textContent")).includes('量'));check(site+' '+width+' '+appearance+' tap OHLCV');
    const dayCount=await evaluate("return document.querySelector('.chart-viewport-tools span').textContent");await evaluate("Array.from(Array.from(document.querySelectorAll('.chart-tools .range')).find(e=>e.getAttribute('aria-label')==='K 線週期').querySelectorAll('button')).find(b=>b.textContent==='60 分').click();return true");
    await until(()=>evaluate("return document.querySelector('.candles')?.getAttribute('aria-label')?.startsWith('60 分')"),'actual sixty minute mapping');
    assert.notEqual(await evaluate("return document.querySelector('.chart-viewport-tools span').textContent"),dayCount);assert.match(await evaluate("return document.querySelector('.candle-tooltip').textContent"),/\d{2}:\d{2}/);await bounds(width);check(site+' '+width+' '+appearance+' sixty-minute data / own indicators / timestamp');
    await shot('premium-v22-'+site+'-'+appearance+'-'+width+'.png');
    await evaluate("Array.from(Array.from(document.querySelectorAll('.chart-tools .range')).find(e=>e.getAttribute('aria-label')==='K 線週期').querySelectorAll('button')).find(b=>b.textContent==='日 K').click();return true");await pause(100);
   }
  }
 }
 mode='unlocked';
 for(const width of [Number(process.argv[3]||390)]){await command('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});await navigate('etf');await until(()=>evaluate("return document.querySelectorAll('.etf-holding-card').length===2"),'ETF changes');await bounds(width);assert.ok((await evaluate("return document.querySelector('.etf-changes').textContent")).includes('+0.001 張'));assert.equal(await evaluate("return document.querySelectorAll('.etf-observation-notice').length"),1);check('ETF '+width+' compact changes / small nonzero lots / notice once');await evaluate("Array.from(document.querySelectorAll('.etf-holding-tabs button')).find(b=>b.textContent==='全部持股').click();return true");await pause(80);assert.equal(await evaluate("return document.querySelectorAll('.etf-holding-card').length"),3);check('ETF '+width+' complete holdings explicit');}
 etfZero=true;await navigate('etf');await until(()=>evaluate("return document.querySelector('.etf-changes')?.textContent.includes('本比較期間沒有可驗證的持股數量變化。')"),'zero difference');assert.equal(await evaluate("return document.querySelectorAll('.etf-holding-card').length"),0);check('zero changes distinguished from insufficient pair');
 intradayFail=true;await navigate('');await until(()=>evaluate("return document.querySelector('.premium-quote-price strong')?.textContent&&!document.querySelector('.premium-quote-price strong').textContent.includes('—')"),'new quote');await evaluate("document.getElementById('stock-tab-technical').click();return true");await pause(150);await evaluate("Array.from(Array.from(document.querySelectorAll('.chart-tools .range')).find(e=>e.getAttribute('aria-label')==='K 線週期').querySelectorAll('button')).find(b=>b.textContent==='60 分').click();return true");await until(()=>evaluate("return document.querySelector('#stock-panel-technical').textContent.includes('目前無可驗證的 60 分鐘分時資料')"),'unavailable intraday');assert.equal(await evaluate("return !!document.querySelector('#stock-panel-technical .candles')"),false);check('unavailable intraday never renders daily fallback');
 assert.equal(errors.length,0,JSON.stringify(errors));writeFileSync(folder+'ui-v22-'+(process.argv[2]||'unlocked')+'-'+(process.argv[3]||390)+'-report.json',JSON.stringify({checks:checks.length,results:checks,errors,fixtureDisclosure:'Synthetic local QA, not real intraday / production market data'},null,2));console.log(JSON.stringify({site:process.argv[2]||'unlocked',width:+(process.argv[3]||390),checks:checks.length,errors}));
}catch(e){console.error(JSON.stringify({error:String(e),errors}));throw e;}finally{ws?.close();chrome.kill();}
