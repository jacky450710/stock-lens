import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {runtime,loadRuntime} from './v2-runtime.mjs';
import {loadTS} from './load-ts.mjs';
const {parseYahooIntraday}=await loadTS('lib/intraday-candles.ts');
const {hourlyIndicators,buildCdpResonance}=await loadTS('lib/cdp-resonance.ts');
const policy=await loadTS('lib/intraday-source-policy.ts');
// Synthetic protocol fixtures only; never used as observed production prices.
function payload(symbol='2330',market='上市'){
 const timestamp=[];
 for(let day=0;day<23;day++){
  const date=new Date(Date.parse('2026-09-21T00:00:00Z')+day*86400000);if([0,6].includes(date.getUTCDay()))continue;
  for(let n=0;n<54;n++)timestamp.push((Date.parse(date.toISOString().slice(0,10)+'T09:00:00+08:00')+n*300000)/1000);
 }
 const quote=Object.fromEntries(['open','high','low','close','volume'].map(k=>[k,timestamp.map(()=>({open:100,high:101,low:99,close:100,volume:1000})[k])]));
 return {chart:{result:[{meta:{symbol:symbol+(market==='上櫃'?'.TWO':'.TW'),currency:'TWD',exchangeTimezoneName:'Asia/Taipei',dataGranularity:'5m'},timestamp,indicators:{quote:[quote]}}]}};
}
async function context(vars={}){
 const sqlite=runtime();Object.assign(globalThis.__v2env,{STOCK_LENS_MODE:'unlocked',FUGLE_API_KEY:'UNUSED-LOCAL-FIXTURE'},vars);
 const jobs=[];globalThis.__yahooJobs=jobs;
 const bundled=await build({entryPoints:['app/api/intraday/route.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'local-runtime',setup(b){b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export const env=globalThis.__v2env;export function waitUntil(p){globalThis.__yahooJobs.push(p)}'}));}}]});
 const route=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64')+'#'+crypto.randomUUID());
 return {sqlite,route,jobs,store:await loadRuntime('lib/server-snapshot.ts',true)};
}
const req=(symbol='2330',refresh=false)=>new Request('https://local.test/api/intraday?id='+symbol+(refresh?'&refresh=1':''));
test('Yahoo is the explicit default; Fugle requires opt-in; safe-hold remains available',()=>{
 assert.equal(policy.INTRADAY_SAFE_HOLD,false);assert.equal(policy.intradaySource(), 'yahoo');assert.equal(policy.intradaySource('yahoo'),'yahoo');assert.equal(policy.intradaySource('fugle'),'fugle');assert.equal(policy.intradaySource('invalid'),'yahoo');
});
for(const [symbol,market] of [['2330','上市'],['2327','上市'],['6488','上櫃']])test(`${symbol} fixture: 5m→60m, short closing bar, shares, four MAs and unchanged F1 consumer`,()=>{
 const s=parseYahooIntraday(payload(symbol,market),symbol,market);assert.ok(s.bars.length>=60);assert.equal(s.bars[0].inputCount,12);assert.equal(s.bars[4].inputCount,6);assert.equal(s.bars[4].endTime.slice(11,16),'05:30');assert.equal(s.bars[0].volume,12000);assert.equal(s.bars[4].volume,6000);
 const ma=hourlyIndicators(s.bars).ma;for(const p of [5,10,20,60])assert.equal(ma['MA'+p].at(-1),100);
 const reference={symbol,sourceTradeDate:'2026-10-12',applicableTradeDate:s.dataDate,ohlc:{high:102,low:98,close:100},levels:{AL:96,NL:98,CDP:100,NH:102,AH:104},calculationVersion:'existing-cdp-hl2c-v1'};
 const model=buildCdpResonance(reference,s);assert.notEqual(model.status,'unavailable');assert.ok(model.availableMa.includes('MA60'));
 const mismatched=buildCdpResonance({...reference,applicableTradeDate:'2026-10-14'},s);assert.equal(mismatched.zones.length,0);
});
test('parallel requests and repeated force taps use one Yahoo fetch, then real local D1 cache',async()=>{
 const {sqlite,route,store}=await context(),original=globalThis.fetch;let calls=0;
 try{globalThis.fetch=async url=>{calls++;assert.match(String(url),/query1\.finance\.yahoo\.com.*2330.TW/);assert.match(String(url),/interval=5m/);return Response.json(payload());};
 const responses=await Promise.all([route.GET(req()),route.GET(req()),route.GET(req())]);for(const r of responses){assert.equal(r.status,200);assert.match((await r.json()).source,/Yahoo/);}assert.equal(calls,1);
 for(let i=0;i<3;i++){const data=await(await route.GET(req('2330',true))).json();assert.equal(data.cacheStatus,'snapshot');assert.ok(data.bars.length>=60);}assert.equal(calls,1);
 assert.ok((await store.readSnapshot('intraday60:2330',true)).data.bars.length>=60);
 }finally{globalThis.fetch=original;sqlite.close();}
});
test('429 persists provider cooldown; same/different symbols and forced taps cannot flood Yahoo',async()=>{
 const {sqlite,route,store}=await context(),original=globalThis.fetch;let calls=0;
 try{globalThis.fetch=async()=>{calls++;return new Response('',{status:429,headers:{'retry-after':'1200'}});};
 for(const symbol of ['2330','2330','2327','6488']){const r=await route.GET(req(symbol,true)),v=await r.json();assert.equal(r.status,503);assert.match(v.error,/限流/);assert.deepEqual(v.bars,[]);assert.equal(v.sourceStatus,'source_rate_limited');}
 assert.equal(calls,1);const saved=(await store.readSnapshot('intraday:provider-backoff',true)).data;assert.ok(Date.parse(saved.nextRetryAt)-Date.now()>1190_000);
 assert.equal(await store.readSnapshot('intraday60:2330',true),null);
 }finally{globalThis.fetch=original;sqlite.close();}
});
test('429 retains stale trusted history/date/source; no daily substitution or generation overwrite',async()=>{
 const {sqlite,route,store}=await context(),original=globalThis.fetch;
 try{const s=parseYahooIntraday(payload(),'2330','上市');await store.writeSnapshot('intraday60:2330',s,s.dataDate);sqlite.prepare('UPDATE data_snapshots SET updated_at=? WHERE key=?').run(Date.now()-600000,'intraday60:2330');const before=await store.readSnapshot('intraday60:2330',true);
 globalThis.fetch=async()=>new Response('',{status:429});const r=await route.GET(req('2330',true)),v=await r.json();assert.equal(r.status,200);assert.equal(v.stale,true);assert.equal(v.refreshFailed,true);assert.equal(v.dataDate,s.dataDate);assert.deepEqual(v.bars,s.bars);assert.equal((await store.readSnapshot('intraday60:2330',true)).generation,before.generation);
 }finally{globalThis.fetch=original;sqlite.close();}
});
test('cache-first stale response schedules only one bounded refresh; nothing blocks old candles',async()=>{
 const {sqlite,route,store,jobs}=await context(),original=globalThis.fetch;let calls=0;
 try{const s=parseYahooIntraday(payload(),'2330','上市');await store.writeSnapshot('intraday60:2330',s,s.dataDate);sqlite.prepare('UPDATE data_snapshots SET updated_at=? WHERE key=?').run(Date.now()-600000,'intraday60:2330');globalThis.fetch=async()=>{calls++;return new Response('',{status:429});};
 const v=await(await route.GET(req())).json();assert.deepEqual(v.bars,s.bars);assert.equal(v.cacheStatus,'snapshot');assert.equal(v.stale,true);await Promise.all(jobs);assert.equal(calls,1);
 }finally{globalThis.fetch=original;sqlite.close();}
});
test('wrong-symbol cached row is not returned as requested stock',async()=>{
 const {sqlite,route}=await context(),original=globalThis.fetch;
 try{const wrong=parseYahooIntraday(payload('2327'),'2327','上市');sqlite.prepare('INSERT INTO data_snapshots(key,payload,data_date,updated_at) VALUES (?,?,?,?)').run('intraday60:2330',JSON.stringify(wrong),wrong.dataDate,Date.now());globalThis.fetch=async()=>new Response('',{status:429});const r=await route.GET(req());assert.equal(r.status,503);assert.deepEqual((await r.json()).bars,[]);
 }finally{globalThis.fetch=original;sqlite.close();}
});
test('invalid Yahoo schema is not published or rendered as successful MA60',async()=>{
 const {sqlite,route,store}=await context(),original=globalThis.fetch;
 try{globalThis.fetch=async()=>Response.json({chart:{result:[]}});const r=await route.GET(req());assert.equal(r.status,503);assert.deepEqual((await r.json()).bars,[]);assert.equal(await store.readSnapshot('intraday60:2330',true),null);
 }finally{globalThis.fetch=original;sqlite.close();}
});
test('Locked unauthenticated requests are still rejected before source/cache access',async()=>{
 const {sqlite,route}=await context({STOCK_LENS_MODE:'locked'}),original=globalThis.fetch;try{globalThis.fetch=async()=>assert.fail('not authorized');assert.equal((await route.GET(req())).status,401);}finally{globalThis.fetch=original;sqlite.close();}
});
test('client has no polling timer, deduplicates a stable refresh key and keeps historical chart separate from resonance',()=>{
 const ui=readFileSync('preview/midnight-f1.tsx','utf8');assert.doesNotMatch(ui,/setInterval/);assert.match(ui,/retryAfter\.current\[symbol\]/);assert.doesNotMatch(ui,/:refresh:'\+retry/);assert.match(ui,/<ResonanceChart model=\{chartModel\}/);assert.match(ui,/const model=useMemo\(\(\)=>buildCdpResonance/);assert.match(ui,/setError\(intradayErrorMessage\(e\)\)/);
});

// Regression cases reproduced against deployed v20 source before the fix.
for(const [kind,expected] of [['403','source_forbidden'],['network','source_network_error'],['json','source_invalid_json'],['empty','source_empty'],['range','source_range_unavailable']])test(`v20 regression: ${kind} keeps its true source failure category`,async()=>{
 const {sqlite,route}=await context(),original=globalThis.fetch;
 try{
  globalThis.fetch=async()=>{
   if(kind==='403')return new Response('forbidden',{status:403});
   if(kind==='network')throw new TypeError('local simulated connection failure');
   if(kind==='json')return new Response('{invalid',{headers:{'content-type':'application/json'}});
   if(kind==='empty'){const p=payload();p.chart.result[0].timestamp=[];for(const k of ['open','high','low','close','volume'])p.chart.result[0].indicators.quote[0][k]=[];return Response.json(p);}
   return Response.json({chart:{result:null,error:{code:'Unprocessable Entity',description:'5m data not available for the requested range; must be within the last 60 days'}}});
  };
  const response=await route.GET(req());assert.equal(response.status,503);
  const data=await response.json();assert.equal(data.sourceStatus,expected);assert.deepEqual(data.bars,[]);
 }finally{globalThis.fetch=original;sqlite.close();}
});

test('v20 regression: mixed explicit timezones preserve chronological open/close',async()=>{
 const {aggregateIntraday60}=await loadTS('lib/intraday-candles.ts');
 const base={symbol:'2330',source:'EXPLICIT TEST ONLY',high:110,low:90,volume:100};
 const bars=aggregateIntraday60([
  {...base,startTime:'2026-10-14T09:00:00+08:00',open:100,close:101},
  {...base,startTime:'2026-10-14T01:05:00Z',open:102,close:103},
 ],'2330',5,new Date('2026-10-14T06:00:00Z'));
 assert.equal(bars[0].open,100);assert.equal(bars[0].close,103);assert.equal(bars[0].completeness,'partial');
});

for(const symbol of ['2454','2317','0050'])test(`${symbol} route uses the catalog market and one Yahoo 5m request`,async()=>{
 const {sqlite,route}=await context(),original=globalThis.fetch;let calls=0;
 try{globalThis.fetch=async url=>{calls++;assert.equal(new URL(url).hostname,'query1.finance.yahoo.com');assert.ok(new URL(url).pathname.endsWith(symbol+'.TW'));return Response.json(payload(symbol));};const r=await route.GET(req(symbol));assert.equal(r.status,200);assert.ok((await r.json()).bars.length>=60);assert.equal(calls,1);}finally{globalThis.fetch=original;sqlite.close();}
});
test('Yahoo timeout has no HTTP result, one call, persisted bounded cooldown and readable UI state',async()=>{
 const {sqlite,route,store}=await context(),original=globalThis.fetch;let calls=0;
 try{globalThis.fetch=async()=>{calls++;throw new DOMException('simulated timeout','TimeoutError');};
 for(let i=0;i<2;i++){const response=await route.GET(req());assert.equal(response.status,503);const d=await response.json();assert.equal(d.sourceStatus,'source_timeout');assert.equal(d.providerHttpStatus,null);assert.match(policy.intradayErrorMessage(d),/逾時/);}
 assert.equal(calls,1);assert.equal((await store.readSnapshot('intraday:provider-backoff',true)).data.errorCode,'YAHOO_TIMEOUT');
 }finally{globalThis.fetch=original;sqlite.close();}
});
test('HTTP 422 range rejection is distinguished from a generic HTTP failure',async()=>{
 const {sqlite,route}=await context(),original=globalThis.fetch;
 try{globalThis.fetch=async()=>Response.json({chart:{result:null,error:{description:'5m data not available for requested range; last 60 days'}}},{status:422});const r=await route.GET(req());assert.equal(r.status,503);const d=await r.json();assert.equal(d.sourceStatus,'source_range_unavailable');assert.equal(d.providerHttpStatus,422);assert.deepEqual(d.bars,[]);}finally{globalThis.fetch=original;sqlite.close();}
});
test('front-end client preserves source status and actual response cannot be interpreted as a valid empty chart',async()=>{
 const cache=await loadTS('lib/stock-client-cache.ts'),original=globalThis.fetch;
 try{
  globalThis.fetch=async()=>Response.json({error:'60 分 K 暫無可用資料',sourceStatus:'source_forbidden',nextRetryAt:new Date(Date.now()+60000).toISOString()},{status:503});
  await assert.rejects(cache.stockQuery('60m-diagnostic:'+crypto.randomUUID(),'/api/intraday?id=2330'),e=>{assert.equal(e.sourceStatus,'source_forbidden');assert.match(policy.intradayErrorMessage(e),/403/);return true;});
  assert.equal(policy.intradayErrorMessage({status:401,message:'請登入'}),'請登入');
 }finally{globalThis.fetch=original;}
});
test('unknown stock rejects before provider access; provider identity mismatch never publishes',async()=>{
 const {sqlite,route}=await context(),original=globalThis.fetch;let calls=0;
 try{globalThis.fetch=async()=>{calls++;return Response.json(payload('2327'));};assert.equal((await route.GET(req('2330.TW'))).status,400);assert.equal(calls,0);const r=await route.GET(req());assert.equal(r.status,503);assert.equal((await r.json()).sourceStatus,'validation_failed');}finally{globalThis.fetch=original;sqlite.close();}
});

test('backend faults, API JSON parse faults and client validation faults have different user states',()=>{
 assert.equal(policy.intradayFailure(Error('SIMULATED_STORAGE_FAILURE')).status,'backend_error');
 assert.match(policy.intradayErrorMessage({sourceStatus:'backend_error'}),/服務/);
 assert.match(policy.intradayErrorMessage(new SyntaxError('simulated API JSON failure')),/無法解析/);
 assert.match(policy.intradayErrorMessage(Error('資料驗證未通過，保留最近有效資料')),/格式驗證/);
});
