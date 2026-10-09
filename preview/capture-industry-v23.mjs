import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {loadTS} from '../tests/load-ts.mjs';
const {reclassifyRows,classificationFor}=await loadTS('lib/classification-snapshot.ts');
const {buildSectorSnapshots}=await loadTS('lib/sector-snapshot.ts');
const width=+(process.argv[2]||390),folder='/workspace/work/premium-v23/';mkdirSync(folder,{recursive:true});
const codes=['3017','3324','2421','3338','3653','6805','2330','2383','2313','6139','8021','6446'];
const rows=reclassifyRows(codes.map((id,i)=>({id,name:classificationFor(id).companyName,foreign:200000+i*1000,trust:50000,dealer:-10000,total:240000+i*1000,close:100,volume:10000000,turnover:1000000000,changePct:1,market:classificationFor(id).officialSector==='其他電子業'?'上櫃':'上市'})));
const days=Array.from({length:20},(_,i)=>({date:new Date(Date.UTC(2026,8,10+i)).toISOString().slice(0,10),rows}));
const stock={...JSON.parse(readFileSync('preview/fixture.json')).data,id:'6805',name:'富世達'};
const qa={stock,heatmap:{stocks:rows.map(r=>({...r,symbol:r.id,turnoverValue:r.turnover,changePercent:1})),dataDate:days.at(-1).date,checkedAt:'2026-10-09T00:00:00Z',source:'本地合成驗收資料'},flow:{days,frames:buildSectorSnapshots(days),rows,date:days.at(-1).date,source:'本地合成驗收資料',fetchedAt:'2026-10-09T00:00:00Z'}};
const chrome=spawn('chromium',['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--hide-scrollbars','--remote-debugging-port=9468','--user-data-dir='+folder+'chrome-'+Date.now(),'about:blank'],{stdio:'ignore'});
const pause=ms=>new Promise(r=>setTimeout(r,ms)),checks=[],errors=[];let ws;
async function until(fn,label){for(let i=0;i<100;i++){if(await fn())return;await pause(100)}throw Error(label+' '+errors.join('\n'))}
try{
 let targets;await until(async()=>{try{targets=await(await fetch('http://localhost:9468/json/list')).json();return targets.length}catch{return false}},'Chromium');
 ws=new WebSocket(targets[0].webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));let seq=0;const pending=new Map();
 const command=(method,params={})=>new Promise((r,j)=>{const id=++seq;pending.set(id,{r,j});ws.send(JSON.stringify({id,method,params}))});
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.j(Error(JSON.stringify(m.error))):p.r(m.result)}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text)});
 const evaluate=async body=>{const r=await command('Runtime.evaluate',{expression:'(()=>{'+body+'})()',returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value};
 const check=(name)=>checks.push(name),shot=async name=>{const r=await command('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(folder+name,Buffer.from(r.data,'base64'))};
 await command('Page.enable');await command('Runtime.enable');await command('Page.addScriptToEvaluateOnNewDocument',{source:'window.__INDUSTRY_QA='+JSON.stringify(qa)+';'});
 await command('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});
 await command('Page.navigate',{url:'http://127.0.0.1:8912/preview/production-ui.html?qa=industry'});
 await until(()=>evaluate("return !!document.querySelector('.premium-company-business')"),'real UI rendering');await pause(400);
 const setSelect=async(label,value)=>{await evaluate("const e=document.querySelector('select[aria-label=\""+label+"\"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e,"+JSON.stringify(value)+");e.dispatchEvent(new Event('change',{bubbles:true}));return true");await pause(120)};
 const bounds=async()=>{const b=await evaluate("return {width:innerWidth,scroll:document.documentElement.scrollWidth,cards:[...document.querySelectorAll('.premium-card,.market-heatmap-card,.taxonomy-filter-label select')].filter(e=>e.getBoundingClientRect().width).map(e=>({left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right}))}");assert.ok(b.scroll<=width+1,JSON.stringify(b));assert.ok(b.cards.every(r=>r.left>=-1&&r.right<=width+1),JSON.stringify(b));const text=await evaluate("return [...document.querySelectorAll('.midnight-evidence-metrics b,.premium-industry-tags>*')].filter(e=>e.getBoundingClientRect().width).map(e=>({width:e.clientWidth,scroll:e.scrollWidth,left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right}))");assert.ok(text.every(e=>e.scroll<=e.width+1&&e.right<=width),JSON.stringify(text))};
 for(const theme of ['dark','light']){
  if(await evaluate('return document.documentElement.dataset.theme')!==theme)await evaluate("document.querySelector('[data-premium-theme-toggle]').click();return true");await pause(100);
  await evaluate("document.querySelector('.premium-step[data-node=industry]').click();window.scrollTo(0,0);return true");await pause(80);
  let t=await evaluate("return document.querySelector('#premium-step-evidence').textContent");assert.match(t,/精密樞紐/);assert.match(t,/主要業務/);assert.doesNotMatch(t,/\bpass\b|\bfail\b/);check(theme+' verified industry / Chinese summary');
  await evaluate("document.querySelector('#premium-step-evidence details').open=true;return true");await pause(60);t=await evaluate("return document.querySelector('#premium-step-evidence details').textContent");assert.match(t,/液冷散熱零組件/);assert.match(t,/不因業務介紹加分/);await bounds();check(theme+' separate business and strength evidence');await shot('industry-v23-'+width+'-'+theme+'.png');
  await setSelect('熱力圖產業篩選','fine:散熱／熱管理');await until(()=>evaluate("return [...document.querySelectorAll('.heatmap-stock')].some(e=>e.textContent.includes('富世達'))"),'6805 thermal discovery');assert.equal(await evaluate("return document.querySelectorAll('.heatmap-stock').length"),6);check(theme+' thermal heatmap six controls including 6805');await bounds();
  await setSelect('熱力圖產業篩選','official:28');assert.equal(await evaluate("return [...document.querySelectorAll('.heatmap-stock')].some(e=>e.textContent.includes('雙鴻'))"),false);check(theme+' official sector remains separate');
  await setSelect('熱力圖產業篩選','theme:AI 液冷');assert.ok(await evaluate("return [...document.querySelectorAll('.heatmap-stock')].some(e=>e.textContent.includes('富世達'))"));check(theme+' theme heatmap');
  await setSelect('資金星圖產業篩選','fine:散熱／熱管理');await bounds();assert.ok(await evaluate("return document.querySelector('#qa-flow').textContent.includes('精密轉軸')"));check(theme+' thermal star map preserves secondary group');
  const periods=await evaluate("return [...document.querySelectorAll('#qa-flow button')].filter(b=>['今日','5日','10日','20日'].includes(b.textContent.replaceAll(' ',''))).map(b=>b.textContent.trim())");assert.ok(periods.length>=4,JSON.stringify(periods));check(theme+' existing periods preserved');
  for(const f of ['fine:CCL','theme:矽光子','all']){await setSelect('資金星圖產業篩選',f);await bounds()};check(theme+' all fine/theme filters and missing-state remain responsive');
  await evaluate("document.querySelector('#qa-flow').scrollIntoView({block:'start'});return true");await shot('industry-v23-flow-'+width+'-'+theme+'.png');await evaluate("window.scrollTo(0,0);document.querySelector('.premium-step[data-node=industry]').click();return true");
 }
 assert.equal(errors.length,0,JSON.stringify(errors));writeFileSync(folder+'browser-'+width+'.json',JSON.stringify({width,checks:checks.length,results:checks,errors,fixtureDisclosure:'Local synthetic chart values; company classifications use actual reviewed sources.'},null,2));console.log(JSON.stringify({width,checks:checks.length,errors}));
}finally{ws?.close();chrome.kill()}
