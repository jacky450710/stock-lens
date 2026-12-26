import {maCrossPublication} from './security-fixtures/ma-cross-data.mjs';
import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {resolve} from 'node:path';import {pagesRuntimeConfig,SOURCE_ID,LOCKED_ID} from './runtime-config.mjs';
const root=process.cwd(),require=createRequire(resolve(root,'package.json')),{build}=require('esbuild');let passed=0;const test=async(name,fn)=>{await fn();passed++;console.log('PASS '+name);};
const result=await build({absWorkingDir:root,stdin:{contents:`export {readSnapshot} from './worker/public-snapshot';export {default as worker} from './worker/index.ts';export {env,readerDatabase} from './lib/source-reader-runtime.ts';export {withSourceRuntime} from './lib/source-runtime-context.ts';export {SOURCE_READER_SQL} from './lib/source-reader-sql';`,resolveDir:root,loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'actual-readonly-proxy-empty-module-env',setup(b){b.onResolve({filter:/^cloudflare:workers$/},a=>a.importer.endsWith('/source-reader-runtime.ts')||a.importer.endsWith('/source-update-host.ts')?{path:'raw',namespace:'test'}:{path:resolve(root,'lib/source-reader-runtime.ts')});b.onResolve({filter:/^vinext\/server\/app-router-entry$/},()=>({path:'router',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},a=>({contents:a.path==='raw'?`export const env={};`:`export default {async fetch(){globalThis.__routerCalls=(globalThis.__routerCalls||0)+1;return new Response('<html><title>Stock Lens</title><main>React app router fixture</main></html>',{headers:{'Content-Type':'text/html'}})}}`,loader:'js'}));}}]});
const m=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64')),vars=pagesRuntimeConfig(SOURCE_ID,'stock-lens-unlocked-jacky').vars,assets={fetch:async()=>new Response('asset')},bindings={...vars,ASSETS:assets},ctx={waitUntil(){throw Error('NO_BACKGROUND_WRITES');}},handle=(path,env=bindings,method='GET',headers={})=>m.worker.fetch(new Request('https://stock-lens-unlocked-jacky.pages.dev'+path,{method,headers}),env,ctx);
await test('fetch bindings admit Source with empty module env',async()=>{const r=await handle('/');assert.equal(r.status,200);assert.match(await r.text(),/React app router fixture/);assert.equal(globalThis.__routerCalls,1);});
await test('missing/wrong config still denies; request headers cannot grant access',async()=>{for(const env of [{ASSETS:assets},{...bindings,STOCK_LENS_MODE:'locked'},{...bindings,DATA_JOB_OWNER_PRIVATE:'0'}]){const r=await handle('/',env,'GET',{'X-STOCK-LENS-MODE':'unlocked','X-Owner':'1'});assert.equal(r.status,503);assert.equal((await r.json()).errorCode,'SOURCE_READONLY_DIAGNOSTIC_MODE');}});
await test('HEAD homepage is empty and assets use runtime binding',async()=>{const h=await handle('/',bindings,'HEAD');assert.equal(h.status,200);assert.equal(await h.text(),'');assert.equal(await(await handle('/assets/app-test.js')).text(),'asset');});
await test('health exposes booleans and no secret values',async()=>{const env={...bindings,R2_ACCESS_KEY_ID:'not-a-real-access',R2_SECRET_ACCESS_KEY:'S'.repeat(40),MARKET_READER_V2_SECRET:'H'.repeat(40)},r=await handle('/api/runtime-status',env),text=await r.text(),j=JSON.parse(text);assert.equal(r.status,200);assert.equal(j.contract,'source-pages-runtime-v2');assert(j.ready&&j.configured.r2AccessKey&&j.configured.r2SecretKey&&j.configured.readerHmac);assert(!text.includes(env.R2_SECRET_ACCESS_KEY));assert(!text.includes(env.R2_ACCESS_KEY_ID));assert.equal(j.writesEnabled,false);});
await test('async requests never cross-contaminate credentials',async()=>{const values=await Promise.all(['first','second'].map((key,i)=>m.withSourceRuntime({R2_ACCESS_KEY_ID:key},async()=>{await new Promise(r=>setTimeout(r,10-i*5));return m.env.R2_ACCESS_KEY_ID;})));assert.deepEqual(values,['first','second']);assert.equal(m.env.R2_ACCESS_KEY_ID,undefined);});
let external=0;const original=globalThis.fetch;globalThis.fetch=async input=>{external++;const u=new URL(String(input));if(u.hostname.endsWith('.r2.cloudflarestorage.com')&&u.pathname.endsWith('/institutional_latest.json'))return Response.json({documentType:'institutional-index',unit:'shares',generationId:'runtime-fixture-generation',targetTradeDate:'2026-11-13',shards:[]});return new Response('{}',{status:404});};
try{
await test('actual dashboard Reader sees scoped R2 credentials, no D1',async()=>{const r=await handle('/api/today-dashboard?meta=1',{...bindings,R2_ACCESS_KEY_ID:'fixture-access',R2_SECRET_ACCESS_KEY:'fixture-not-real-secret'});assert.equal(r.status,200,await r.clone().text());assert.equal((await r.json()).generationId,'runtime-fixture-generation');assert(external>0);});
await test('all mutation and bootstrap routes stay closed even with updater enabled',async()=>{const n=external,route=globalThis.__routerCalls;for(const p of ['/api/data-refresh','/api/admin','/api/jobs','/api/source-update','/'])assert.equal((await handle(p,{...bindings,SOURCE_UPDATER_ENABLED:'1'},'POST')).status,405);for(const p of ['/api/source-update','/api/data-refresh','/api/source-http-diagnostics/bootstrap'])assert.equal((await handle(p,{...bindings,SOURCE_UPDATER_ENABLED:'1'})).status,503);await m.worker.scheduled();assert.equal(external,n);assert.equal(globalThis.__routerCalls,route);});
await test('unsigned signed-Reader call remains denied without R2 activity',async()=>{const n=external,r=await handle('/api/locked-v2-market-reader?resource=dashboard',{...bindings,MARKET_READER_V2_SECRET:'H'.repeat(40)});assert([401,403,503].includes(r.status));assert.equal(external,n);});
await test('D1 wrapper retains SELECT allowlist and refuses writers',()=>{const db=m.readerDatabase({prepare(){return {first:async()=>1,all:async()=>[],bind(){return this;}};}});assert.throws(()=>db.prepare('DELETE FROM members'),/DENIED/);assert.throws(()=>db.prepare([...m.SOURCE_READER_SQL][0]).run(),/DENIED/);assert.throws(()=>db.exec('DROP TABLE members'),/DENIED/);});
const privatePolicy='private, no-store',publicPolicy='public, s-maxage=60, stale-while-revalidate=300';
function assertPolicy(response,policy){
 const h=response.headers;
 if(policy)assert.equal(h.get('Cache-Control'),policy);
 assert.equal(h.get('Strict-Transport-Security'),'max-age=31536000; includeSubDomains');
 assert.equal(h.get('X-Frame-Options'),'DENY');
 assert.equal(h.get('X-Content-Type-Options'),'nosniff');
 assert.equal(h.get('Referrer-Policy'),'strict-origin-when-cross-origin');
 assert.equal(h.get('Permissions-Policy'),'camera=(), microphone=(), geolocation=()');
 assert.match(h.get('Content-Security-Policy-Report-Only'),/frame-ancestors 'none'/);
 for(const directive of ["script-src 'self' 'unsafe-inline'","style-src 'self' 'unsafe-inline'","connect-src 'self'"]){
  assert(h.get('Content-Security-Policy-Report-Only').split('; ').includes(directive));
 }
 assert.equal(h.has('Content-Security-Policy'),false);
}
await test('MA-crossover reads at most six verified daily shards per page and does not require precomputed fields',async()=>{
 const saved=globalThis.fetch,{objects,generationId,targetTradeDate}=maCrossPublication(),reads=[];
 globalThis.fetch=async input=>{
  const path=new URL(String(input)).pathname.replace('/stock-lens-private/',''),bytes=objects.get(path);
  reads.push(path);
  return bytes?new Response(bytes,{headers:{'Content-Length':String(bytes.length)}}):new Response(null,{status:404});
 };
 const env={...bindings,R2_ACCESS_KEY_ID:'fixture-access',R2_SECRET_ACCESS_KEY:'fixture-not-real-secret'};
 try{
  const path='/api/today-dashboard?screen=ma-cross';
  const first=await handle(path,env);
  assert.equal(first.status,200,await first.clone().text());
  const row=await first.json();
  assert.equal(row.asOf,targetTradeDate);
  assert.equal(row.generationId,generationId);
  assert.equal(row.nextCursor,6);
  assert.equal(row.sources.length,6);
  const short=row.records.find(row=>row.symbol==='2330');
  assert.equal(short.storedBars,59);
  assert.equal(short.maCross.three,true);
  assert.equal(short.maCross.four,undefined);
  assert.equal(row.records.find(row=>row.symbol==='2430').maCross.four,true);
  assert.equal(reads.filter(path=>path.includes('/daily/')).length,6);
  const second=await handle(path+'&cursor=6&generation='+generationId,env);
  assert.equal(second.status,200);
  assert.equal((await second.json()).records[0].symbol,'2930');
  assert.equal((await handle(path+'&cursor=6&generation=other',env)).status,409);
  assert.equal((await handle(path+'&cursor=6',env)).status,400);
  assert.equal((await handle(path+'&symbol=2330',env)).status,400);
 }finally{globalThis.fetch=saved;}
});
await test('public market crossover assembles same-generation pages and caches only the complete aggregate',async()=>{
 const savedFetch=globalThis.fetch,savedCaches=globalThis.caches;
 const {objects,generationId,targetTradeDate}=maCrossPublication(),entries=new Map(),tasks=[];
 let forwarded=0,upstreamStatus=409;
 const env={...bindings,R2_ACCESS_KEY_ID:'fixture-access',R2_SECRET_ACCESS_KEY:'fixture-not-real-secret'};
 globalThis.caches={default:{
  async match(key){return entries.get(key.url)?.clone();},
  async put(key,response){entries.set(key.url,response.clone());},
 }};
 globalThis.fetch=async(input,init)=>{
  const url=new URL(String(input));
  if(!url.hostname.endsWith('.r2.cloudflarestorage.com')){
   forwarded++;
   assert.equal(url.pathname,'/api/today-dashboard');
   assert.equal(url.searchParams.get('screen'),'ma-cross');
   assert.equal(url.searchParams.get('cursor'),'6');
   assert.equal(url.searchParams.get('generation'),generationId);
   assert.equal(init.headers,undefined);
   assert.equal(init.redirect,'manual');
   if(upstreamStatus===409)return new Response(null,{status:409});
   if(upstreamStatus===302)return Response.redirect('https://redirect-not-allowed.invalid');
   return m.worker.fetch(new Request('https://stock-lens-unlocked-jacky.pages.dev'+url.pathname+url.search),env,
    {waitUntil(p){tasks.push(p);}});
  }
  const bytes=objects.get(url.pathname.replace('/stock-lens-private/',''));
  return bytes?new Response(bytes,{headers:{'Content-Length':String(bytes.length)}}):new Response(null,{status:404});
 };
 const path='/api/today-dashboard?screen=ma-cross-market';
 const read=()=>m.worker.fetch(new Request('https://stock-lens-unlocked-jacky.pages.dev'+path),env,{waitUntil(p){tasks.push(p);}});
 try{
  const mismatch=await read();
  assert.equal(mismatch.status,409);
  assertPolicy(mismatch,privatePolicy);
  assert.equal(entries.size,0);
  upstreamStatus=302;
  const redirect=await read();
  assert.equal(redirect.status,503);
  assertPolicy(redirect,privatePolicy);
  assert.equal(entries.size,0);
  upstreamStatus=200;
  const first=await read();
  assert.equal(first.status,200,await first.clone().text());
  assert.equal(first.headers.get('X-Edge-Cache'),'MISS');
  assertPolicy(first,publicPolicy);
  const body=await first.json();
  assert.equal(body.asOf,targetTradeDate);
  assert.equal(body.sources.length,7);
  assert.equal(body.records.length,7);
  assert.equal(body.records.at(-1).symbol,'2930');
  await Promise.all(tasks);
  const cached=await read();
  assert.equal(cached.headers.get('X-Edge-Cache'),'HIT');
  assert.deepEqual(await cached.json(),body);
  assert.equal(forwarded,3);
  assert.equal((await handle(path+'&cursor=6',env)).status,400);
 }finally{globalThis.fetch=savedFetch;globalThis.caches=savedCaches;}
});
await test('hot ranks share one verified history response and cache without individual stock requests',async()=>{
 const savedFetch=globalThis.fetch,savedCaches=globalThis.caches;
 const {objects,generationId,targetTradeDate}=maCrossPublication(),entries=new Map(),tasks=[];
 const env={...bindings,R2_ACCESS_KEY_ID:'fixture-access',R2_SECRET_ACCESS_KEY:'fixture-not-real-secret'};
 const call=path=>m.worker.fetch(new Request('https://stock-lens-unlocked-jacky.pages.dev'+path),env,{waitUntil(p){tasks.push(p);}});
 let pages=0;
 globalThis.caches={default:{
  async match(key){return entries.get(key.url)?.clone();},
  async put(key,response){entries.set(key.url,response.clone());},
 }};
 globalThis.fetch=async input=>{
  const url=new URL(String(input));
  if(!url.hostname.endsWith('.r2.cloudflarestorage.com')){
   pages++;
   assert.equal(url.pathname+url.search,'/api/today-dashboard?screen=hot-history&cursor=6&generation='+generationId);
   return call(url.pathname+url.search);
  }
  const bytes=objects.get(url.pathname.replace('/stock-lens-private/',''));
  return bytes?new Response(bytes,{headers:{'Content-Length':String(bytes.length)}}):new Response(null,{status:404});
 };
 try{
  const path='/api/today-dashboard?screen=hot-history-market';
  const response=await call(path);
  assert.equal(response.status,200,await response.clone().text());
  assert.equal(response.headers.get('X-Edge-Cache'),'MISS');
  const report=await response.json();
  assert.equal(report.asOf,targetTradeDate);
  assert.equal(report.sources.length,7);
  assert.equal(report.records.length,7);
  assert(report.records.every(row=>row.newHigh===true&&row.newLow===false&&row.closes.length===20));
  await Promise.all(tasks);
  const next=await call(path);
  assert.equal(next.headers.get('X-Edge-Cache'),'HIT');
  assert.deepEqual(await next.json(),report);
  assert.equal(pages,1);
  for(const query of ['screen=hot-history&cursor=6','screen=hot-history-market&cursor=6',
   'screen=hot-history&generation=../private','screen=hot-history-market&symbol=1101']){
   assert.equal((await call('/api/today-dashboard?'+query)).status,400);
  }
 }finally{globalThis.fetch=savedFetch;globalThis.caches=savedCaches;}
});
await test('hot stock previews read a bounded set and preserve official OTC classification',async()=>{
 const saved=globalThis.fetch;
 const {objects,targetTradeDate}=maCrossPublication();
 const reads=[];
 objects.set('minutes/TWSE/23.json',Buffer.from(JSON.stringify({market:'TWSE',prefix:'23',targetTradeDate,stocks:[
  {symbol:'2330',market:'TWSE',bars15:[['09:00',102],['09:15',103]].map(([time,close])=>({
   startTime:targetTradeDate+'T'+time+':00+08:00',open:close,high:close,low:close,close,volume:1000,
  }))},
 ]})));
 globalThis.fetch=async input=>{
  const url=new URL(String(input));
  assert(url.hostname.endsWith('.r2.cloudflarestorage.com'));
  const path=url.pathname.replace('/stock-lens-private/',''),bytes=objects.get(path);
  reads.push(path);
  return bytes?new Response(bytes,{headers:{'Content-Length':String(bytes.length)}}):new Response(null,{status:404});
 };
 const env={...bindings,R2_ACCESS_KEY_ID:'fixture-access',R2_SECRET_ACCESS_KEY:'fixture-not-real-secret'};
 try{
  const base='/api/today-dashboard?screen=hot-trends&date='+targetTradeDate+'&symbols=';
  const response=await handle(base+'TPEx:6263,TWSE:2330,TWSE:2430',env);
  assert.equal(response.status,200,await response.clone().text());
  const result=await response.json();
  assert.equal(result.asOf,targetTradeDate);
  assert.equal(result.records[0].industry,'通信網路業');
  assert.deepEqual(result.records[1].prices,[102,103]);
  assert.equal(result.records[1].daily.closes.length,20);
  assert.deepEqual(result.records[2].prices,[]);
  assert.equal(result.records[2].daily.closes.length,20);
  const calls=reads.length;
  for(const query of ['TWSE:2330,TWSE:2330','TPEx:../../','TWSE:2330&refresh=1','TWSE:2330,TWSE:2331,TWSE:2332,TWSE:2333,TWSE:2334,TWSE:2335,TWSE:2336']){
   assert.equal((await handle(base+query,env)).status,400);
  }
  assert.equal(reads.length,calls);
 }finally{globalThis.fetch=saved;}
});
await test('Source exposes only the public mode',async()=>{
 const r=await handle('/api/mode');
 assert.equal(r.headers.get('X-Edge-Cache'),'BYPASS');
 assertPolicy(r,privatePolicy);
 assert.deepEqual(await r.json(),{mode:'unlocked'});
});
await test('Source rejects unsupported API methods before reading a body or scheduling work',async()=>{
 for(const path of ['/api/mode','/api/today-dashboard','/api/market-heatmap','/api/market-flow','/api/source-update']){
  for(const method of ['POST','PUT','DELETE']){
   const request=new Request('https://stock-lens-unlocked-jacky.pages.dev'+path,{method});
   for(const key of ['body','text','json','formData','arrayBuffer'])
    Object.defineProperty(request,key,{get(){throw Error('METHOD_ADMISSION_TOUCHED_BODY')}});
   const started=performance.now(),response=await m.worker.fetch(request,bindings,ctx);
   assert.equal(response.status,405);
   assert.equal(response.headers.get('Allow'),'GET, HEAD, OPTIONS');
   assert.equal(response.headers.get('X-Edge-Cache'),'BYPASS');
   assertPolicy(response,privatePolicy);
   assert.deepEqual(await response.json(),{errorCode:'METHOD_NOT_ALLOWED'});
   assert(performance.now()-started<1000);
  }
 }
 const options=await handle('/api/mode',bindings,'OPTIONS');
 assert.equal(options.status,204);
 assert.equal(options.headers.get('Allow'),'GET, HEAD, OPTIONS');
 const head=await handle('/api/mode',bindings,'HEAD');
 assert.equal(head.status,200);assert.equal(await head.text(),'');
});
await test('Source page, asset and refusal responses receive security headers; no mutation can be cached',async()=>{
 for(const path of ['/','/youtube-analysis','/api/mode','/api/runtime-status','/api/source-update','/api/diagnostics','/api/locked-v2-market-reader','/api/today-market-summary?date=invalid']){
  assertPolicy(await handle(path),privatePolicy);
 }
 assertPolicy(await handle('/assets/app-test.js'));
 for(const path of ['/api/stock','/api/source-update','/api/today-dashboard','/api/search']){
  const r=await handle(path,bindings,'POST');
  assert.equal(r.status,405);assertPolicy(r,privatePolicy);
 }
});
await test('unexpected Source asset failures retain security headers and stay private',async()=>{
 const env={...bindings,ASSETS:{async fetch(){throw Error('fixture upstream failure');}}};
 const response=await handle('/assets/app-test.js',env);
 assert.equal(response.status,503);
 assertPolicy(response,privatePolicy);
 assert.deepEqual(await response.json(),{errorCode:'SOURCE_READ_UNAVAILABLE'});
 const head=await handle('/assets/app-test.js',env,'HEAD');
 assert.equal(head.status,503);
 assertPolicy(head,privatePolicy);
 assert.equal(await head.text(),'');
});
await test('YouTube snapshot streams published bytes through one response cache',async()=>{
 const original=globalThis.caches,objects=new Map();
 const body='{"mentions": {}}\n';
 let reads=0;
 globalThis.caches={default:{
  match:async key=>objects.get(key.url)?.clone(),
  put:async(key,r)=>{objects.set(key.url,r);},
 }};
 const env={...bindings,R2_ACCESS_KEY_ID:'fixture-access',R2_SECRET_ACCESS_KEY:'fixture-not-real-secret'};
 const savedFetch=globalThis.fetch;
 globalThis.fetch=async input=>{
  const url=new URL(String(input));
  assert.equal(url.pathname,'/stock-lens-private/youtube_analysis_latest.json');
  reads++;
  return new Response(body,{headers:{'Content-Length':String(body.length)}});
 };
 try{
  const writes=[];
  for(let i=0;i<2;i++){
   const response=await m.worker.fetch(new Request('https://stock-lens-unlocked-jacky.pages.dev/api/youtube-analysis'),env,{waitUntil(task){writes.push(task);}});
   assert.equal(response.headers.get('X-Edge-Cache'),i===0?'MISS':'HIT');
   assert.equal(response.status,200);
   assertPolicy(response,publicPolicy);
   assert.equal(await response.text(),body);
   await Promise.all(writes);
  }
  assert.equal(reads,1);
 }finally{globalThis.caches=original;globalThis.fetch=savedFetch;}
});
await test('TDCC streams one symbol from R2, caches public GET for an hour and refuses unbounded requests',async()=>{
 const saved=globalThis.caches,savedFetch=globalThis.fetch,entries=new Map(),writes=[],reads=[];
 const payload='{"schemaVersion":1,"symbol":"2330","history":[]}';
 const env={...bindings,R2_ACCESS_KEY_ID:'fixture-access',R2_SECRET_ACCESS_KEY:'fixture-not-real-secret'};
 globalThis.fetch=async (input,init)=>{
  const url=new URL(String(input)),key=url.pathname;
  assert.equal(url.hostname.endsWith('.r2.cloudflarestorage.com'),true);
  assert.match(key,/^\/stock-lens-private\/tdcc\/(?:\d{4}|latest_summary)\.json$/);
  reads.push(key);
  return key.endsWith('/2330.json')||key.endsWith('/latest_summary.json')
   ?new Response(init.method==='HEAD'?null:payload,{headers:{'Content-Length':String(payload.length)}})
   :new Response(null,{status:404});
 };
 globalThis.caches={default:{
  match:async key=>entries.get(key.url)?.clone(),
  put:async(key,response)=>{assert.equal(response.headers.get('Cache-Control'),'public, max-age=3600');entries.set(key.url,response);},
 }};
 const get=(path,init)=>m.worker.fetch(new Request('https://stock-lens-unlocked-jacky.pages.dev'+path,init),env,{waitUntil(p){writes.push(p);}});
 const path='/api/tdcc?symbol=2330';
 try{
  for(const expected of ['MISS','HIT']){
   const response=await get(path);
   assertPolicy(response,'public, s-maxage=3600, stale-while-revalidate=300');
   assert.equal(response.headers.get('X-Edge-Cache'),expected);
   assert.equal(await response.text(),payload);
   await Promise.all(writes);
  }
  for(const expected of ['MISS','HIT']){
   const response=await get('/api/tdcc-summary');
   assertPolicy(response,'public, s-maxage=3600, stale-while-revalidate=300');
   assert.equal(response.headers.get('X-Edge-Cache'),expected);
   assert.equal(await response.text(),payload);
   await Promise.all(writes);
  }
  assert.deepEqual(reads,['/stock-lens-private/tdcc/2330.json','/stock-lens-private/tdcc/latest_summary.json']);
  const head=await get(path,{method:'HEAD'});
  assert.equal(head.status,200);assert.equal(await head.text(),'');
  assertPolicy(head,privatePolicy);
  const missing=await get('/api/tdcc?symbol=0050');
  assert.equal(missing.status,404);assertPolicy(missing,privatePolicy);
  const cookie=await get(path,{headers:{cookie:'member=fixture'}});
  assertPolicy(cookie,privatePolicy);assert.equal(cookie.headers.get('X-Edge-Cache'),'BYPASS');
  const before=reads.length;
  assert.equal((await get('/api/tdcc?symbol=2330&symbol=0050')).status,400);
  assert.equal((await get(path,{method:'POST'})).status,405);
  assert.equal((await get('/api/tdcc-summary?symbol=2330')).status,400);
  assert.equal((await get('/api/tdcc-summary',{method:'POST'})).status,405);
  assert.equal(reads.length,before);
  assert.equal(entries.size,2);
 }finally{globalThis.caches=saved;globalThis.fetch=savedFetch;}
});
await test('Source Edge Cache keys retain queries and cannot bypass admission, credential checks or refresh',async()=>{
 const saved=globalThis.caches,entries=new Map(),writes=[];
 let matches=0;
 globalThis.caches={default:{
  match:async key=>{matches++;return entries.get(key.url)?.clone();},
  put:async(key,r)=>{entries.set(key.url,r);},
 }};
 const env={...bindings,R2_ACCESS_KEY_ID:'fixture-access',R2_SECRET_ACCESS_KEY:'fixture-not-real-secret'};
 const path='/api/today-dashboard?meta=1';
 const read=(path,env,headers)=>m.worker.fetch(new Request('https://stock-lens-unlocked-jacky.pages.dev'+path,{headers}),env,{waitUntil(p){writes.push(p);}});
 try{
  const readsBefore=external;
  const first=await read(path,env);
  assertPolicy(first,publicPolicy);assert.equal(first.headers.get('X-Edge-Cache'),'MISS');
  await Promise.all(writes);
  assert.equal(entries.size,1);
  const hit=await read(path,env);
  assertPolicy(hit,publicPolicy);assert.equal(hit.headers.get('X-Edge-Cache'),'HIT');
  assert.equal(external-readsBefore,2,'cache HIT must skip the root pointer and index reads');
  assert.deepEqual(await hit.json(),await first.json());
  assert.equal(matches,2);assert.equal(writes.length,1);
  const denied=await read(path,{ASSETS:assets});
  assert.equal(denied.status,503);assertPolicy(denied,privatePolicy);
  for(const headers of [{cookie:'member=fixture'},{Authorization:'fixture'},{'X-Market-Reader-Client':'fixture'}]){
   assertPolicy(await read(path,env,headers),privatePolicy);
  }
  assertPolicy(await read(path+'&refresh=1',env),privatePolicy);
  assert.equal(matches,2);
  assertPolicy(await read('/api/today-dashboard?screen=bad',env),privatePolicy);
  assert.equal(matches,3);assert.equal(entries.size,1);
  const snapshot=(path,init={})=>{
   const url=new URL(path,'https://stock-lens-unlocked-jacky.pages.dev');
   return m.withSourceRuntime(env,()=>m.readSnapshot(new Request(url),url,{waitUntil(p){writes.push(p);}},async()=>Response.json({path},init)));
  };
  for(const route of ['today-market-summary','market-flow','market-heatmap?protocol=heatmap-v26','youtube-analysis','search?q=23','stock?id=2330','stock?id=2308','stock-news','institutional','intraday']){
   const url='/api/'+route,r=await snapshot(url,{headers:{'CDN-Cache-Control':'no-store'}});
   assertPolicy(r,publicPolicy);assert.equal(r.headers.get('X-Edge-Cache'),'MISS');assert.equal(r.headers.has('CDN-Cache-Control'),false);
   assert.equal((await r.json()).path,url);
  }
  assertPolicy(await snapshot('/api/search'),publicPolicy.replace('age=60','age=300'));
  const count=writes.length;
  for(const init of [{status:503},{headers:{'Set-Cookie':'fixture=1'}},{headers:{Vary:'Cookie'}}]){
   assertPolicy(await snapshot('/api/quote',init),privatePolicy);
  }
  assert.equal(writes.length,count);
  await Promise.all(writes);
 }finally{globalThis.caches=saved;}
});
await test('eight public MISSes share one R2 stream and one cache fill, then read independent bodies',async()=>{
 const savedFetch=globalThis.fetch,savedCache=globalThis.caches,entries=new Map(),tasks=[];
 const env={...bindings,R2_ACCESS_KEY_ID:'fixture-access',R2_SECRET_ACCESS_KEY:'fixture-not-real-secret'};
 const get=()=>m.worker.fetch(new Request('https://stock-lens-unlocked-jacky.pages.dev/api/tdcc?symbol=2330'),env,{waitUntil(p){tasks.push(p);}});
 const payload='{"symbol":"2330","history":[]}';
 let gets=0,puts=0,missing=true;
 globalThis.fetch=async input=>{
  assert.equal(new URL(String(input)).pathname,'/stock-lens-private/tdcc/2330.json');
  gets++;
  return missing?new Response(null,{status:404}):new Response(payload,{headers:{'Content-Length':String(payload.length)}});
 };
 globalThis.caches={default:{
  match:async key=>entries.get(key.url)?.clone(),
  async put(key,response){puts++;await new Promise(resolve=>setImmediate(resolve));entries.set(key.url,response);}
 }};
 try{
  assert.equal((await get()).status,404);
  assert.equal(gets,1);assert.equal(puts,0);
  missing=false;
  const results=await Promise.all(Array.from({length:8},get));
  await Promise.all(tasks);
  assert.equal(gets,2);assert.equal(puts,1);
  assert.equal(results.filter(r=>r.headers.get('X-Edge-Cache')==='MISS').length,1);
  assert.equal(results.filter(r=>r.headers.get('X-Edge-Cache')==='HIT').length,7);
  for(const r of results)assert.equal(await r.text(),payload);
  entries.clear();
  globalThis.caches.default.put=async()=>{throw Error('cache unavailable');};
  assert.equal(await (await get()).text(),payload);
  await Promise.all(tasks);
  assert.equal(await (await get()).text(),payload);
  await Promise.all(tasks);
  assert.equal(gets,4);
 }finally{globalThis.fetch=savedFetch;globalThis.caches=savedCache;}
});
await test('both institutional feeds offline: empty contract or last dated market flow, never invented rows',async()=>{
 const savedFetch=globalThis.fetch,savedCache=globalThis.caches;
 globalThis.caches=undefined;
 globalThis.fetch=async()=>new Response(null,{status:503});
 const date='2026-01-06',rows=[{id:'2330',market:'TWSE',foreign:-124}];
 const DB={prepare(){return {bind(key){return {
  async first(){
   if(key.startsWith('market-flow:summary:'))return {payload:JSON.stringify({rows:[null]}),data_date:'2026-01-07',updated_at:Date.parse('2026-01-07')};
   return key.startsWith('market-flow:history:')?{payload:JSON.stringify({rows,institutionalDate:date}),data_date:date,updated_at:Date.parse(date)}:null;
  },
  async all(){return {results:[]};}
 };}};}};
 try{
  const empty=await handle('/api/market-flow');
  assert.equal(empty.status,200);
  const data=await empty.json();
  assert.equal(data.empty,true);assert.equal(data.stale,false);
  assert.equal(data.status,'unavailable');assert.equal(data.dataDate,null);
  assert.deepEqual(data.rows,[]);assert.deepEqual(data.historyDates,[]);
  const retained=await handle('/api/market-flow',{...bindings,DB});
  assert.equal(retained.status,200);
  const fallback=await retained.json();
  assert.equal(fallback.stale,true);assert.equal(fallback.empty,false);
  assert.equal(fallback.dataDate,date);assert.equal(fallback.institutionalDate,date);
  assert.deepEqual(fallback.rows,rows);
 }finally{globalThis.fetch=savedFetch;globalThis.caches=savedCache;}
});
}finally{globalThis.fetch=original;}
await test('Pages ships non-secret admission config; Locked is never unlocked',()=>{const c=pagesRuntimeConfig(SOURCE_ID,'stock-lens-unlocked-jacky');assert.equal(c.vars.STOCK_LENS_MODE,'unlocked');assert.equal(c.vars.SOURCE_UPDATER_ENABLED,'0');assert(!JSON.stringify(c).includes('R2_SECRET'));const locked=pagesRuntimeConfig(LOCKED_ID,'stock-lens-locked-jacky').vars;assert.equal(locked.STOCK_LENS_MODE,'locked');assert.equal(locked.LOCKED_V2_SITE_ID,LOCKED_ID);assert.equal(locked.LOCKED_V2_GATEWAY_SECRET,undefined);assert.equal(locked.LOCKED_V2_READER_SECRET,undefined);assert.throws(()=>pagesRuntimeConfig('wrong','stock-lens-unlocked-jacky'),/IDENTITY/);});
console.log(JSON.stringify({tests:passed,failed:0,mode:'actual Source Worker/Reader, isolated runtime/router/R2 fixtures'}));
