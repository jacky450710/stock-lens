import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {loadTS} from './load-ts.mjs';
const f=await loadTS('lib/fugle-60m.ts');
const canonical=await loadTS('lib/intraday-candles.ts');
// Synthetic local contract responses, NOT the user's real 85 candles.
function payload(){
 const data=[],today=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
 for(let ago=26;ago>=1;ago--){
  const date=new Date(Date.parse(today+'T00:00:00Z')-ago*86400000);
  if([0,6].includes(date.getUTCDay()))continue;
  for(let hour=9;hour<=13;hour++)data.push({date:`${date.toISOString().slice(0,10)}T${hour.toString().padStart(2,'0')}:00:00.000+08:00`,open:100,high:101,low:99,close:100,volume:12});
 }
 return {symbol:'2330',exchange:'TWSE',market:'TSE',type:'EQUITY',timeframe:'60',data};
}
const built=await build({entryPoints:['app/api/intraday/route.ts'],bundle:true,platform:'node',format:'esm',write:false,
 plugins:[{name:'no-real-storage',setup(b){
  b.onResolve({filter:/^(cloudflare:workers|.*server-snapshot|.*fundamental-read-transport|.*membership)$/},a=>({path:a.path,namespace:'mock'}));
  b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:a.path==='cloudflare:workers'?
   'export const env=globalThis.__fallback.env; export function waitUntil(p){globalThis.__fallback.waits.push(p)}':
   a.path.endsWith('server-snapshot')?
   `export async function readSnapshot(key){return globalThis.__fallback.cache.get(key)||null}
    export async function writeSnapshot(key,data,dataDate){globalThis.__fallback.writes.push(key);globalThis.__fallback.cache.set(key,{data,dataDate,updatedAt:Date.now()})}`:
   a.path.endsWith('membership')?
   `// Unit-only admission stub; actual guards are covered by locked-fail-closed.test.mjs.
    export class AccessError extends Error{constructor(message){super(message);this.status=401}};export async function authenticated(){if(!globalThis.__fallback.memberAllowed)throw new AccessError('denied');return {role:'member',status:'trial',remaining:5,canAnalyze:true}};export async function assertMemberStockAccess(m){return m};export async function canReadStock(){globalThis.__fallback.memberChecks++;if(!globalThis.__fallback.memberAllowed)throw new AccessError('denied')};export function failure(){return Response.json({error:'denied'},{status:401})}`:
   `export async function readSourceIntraday(){globalThis.__fallback.upstreamCalls++;return globalThis.__fallback.upstream}`
  }));
 }}]});
async function setup(vars={}){
 globalThis.__fallback={env:{STOCK_LENS_MODE:'locked',FUGLE_API_KEY:'synthetic-test-placeholder',INTRADAY_FUGLE_FALLBACK:'1',INTRADAY_FUGLE_CONTRACT:'lots-start-regular-v1',...vars},cache:new Map(),writes:[],waits:[],upstreamCalls:0,memberAllowed:true,memberChecks:0};
 const route=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64')+'#'+crypto.randomUUID());
 return {route,state:globalThis.__fallback};
}
async function withMock(vars,body,fetcher){
 const {route,state}=await setup(vars),original=globalThis.fetch;
 globalThis.fetch=fetcher;
 try{await body(route,state);}finally{await Promise.allSettled(state.waits);globalThis.fetch=original;}
}
const request=(refresh=false)=>new Request('http://local.invalid/api/intraday?id=2330'+(refresh?'&refresh=1':''));
const cooling=(httpStatus=429)=>({data:{httpStatus,status:httpStatus===429?'source_rate_limited':'source_timeout',nextRetryAt:new Date(Date.now()+60000).toISOString()},updatedAt:Date.now()});
test('Yahoo 429 -> one Fugle GET -> validated cache, no Yahoo retry',async()=>{
 let y=0,g=0;
 await withMock({},async(route,state)=>{
  const r=await route.GET(request());const value=await r.json();assert.equal(r.status,200);
  assert.equal(value.source,'fugle');assert.equal(value.bars.length,payload().data.length);
  assert.equal(value.bars.at(-1).endTime.slice(11,16),'05:30');assert.equal(value.bars[0].volume,12000);
  assert.equal(y,1);assert.equal(g,1);canonical.assertIntradayPublication(value);
  assert.equal(state.cache.get('intraday:provider-backoff').data.httpStatus,429);
  assert.equal(state.cache.get('intraday60:2330').data.source,'fugle');
 },async(url,init)=>{
  assert.equal(init.redirect,'manual');
  if(String(url).includes('yahoo')){y++;return new Response('',{status:429});}
  g++;assert.equal(new URL(url).searchParams.get('timeframe'),'60');
  const u=new URL(url);assert.equal((Date.parse(u.searchParams.get('to'))-Date.parse(u.searchParams.get('from')))/86400000,27);
  return Response.json(payload());
 });
});
for(const vars of [{INTRADAY_FUGLE_FALLBACK:undefined},{INTRADAY_FUGLE_FALLBACK:'0'},{INTRADAY_FUGLE_CONTRACT:undefined},{INTRADAY_FUGLE_CONTRACT:'unverified'}])test('flag / unit contract fail closed '+JSON.stringify(vars),async()=>{
 let calls=0;await withMock(vars,async route=>{assert.equal((await route.GET(request())).status,503);assert.equal(calls,1);},async url=>{calls++;assert.match(String(url),/yahoo/);return new Response('',{status:429});});
});
test('existing Yahoo 429 cooldown calls Fugle once, Yahoo zero; concurrent requests dedup',async()=>{
 let calls=0;await withMock({},async(route,state)=>{
  state.cache.set('intraday:provider-backoff',cooling());
  const responses=await Promise.all([route.GET(request()),route.GET(request())]);
  assert.ok(responses.every(r=>r.status===200));assert.equal(calls,1);
 },async url=>{calls++;assert.match(String(url),/api\.fugle\.tw/);return Response.json(payload());});
});
test('unrelated cooldown does not activate Fugle',async()=>{
 await withMock({},async(route,state)=>{state.cache.set('intraday:provider-backoff',cooling(null));assert.equal((await route.GET(request())).status,503);},async()=>assert.fail('no provider request'));
});
for(const status of [401,403,429,500])test(`Fugle ${status}: one attempt, independent cooldown, no source loop`,async()=>{
 let y=0,g=0;await withMock({},async(route,state)=>{
  const response=await route.GET(request()),body=await response.json();assert.equal(response.status,503);
  assert.equal(body.providerHttpStatus,status);assert.equal(body.source,'fugle');assert.match(body.sourceStatus,/^fugle_/);
  assert.equal(y,1);assert.equal(g,1);assert.equal(state.cache.has('intraday60:2330'),false);
  if(status!==500){await route.GET(request(true));assert.equal(y,1);assert.equal(g,1);}
 },async url=>{if(String(url).includes('yahoo')){y++;return new Response('',{status:429});}g++;return new Response('',{status});});
});
for(const [label,mutate,code] of [
 ['59 candles',p=>p.data=p.data.slice(0,59),'FUGLE_INSUFFICIENT_DATA'],
 ['negative volume',p=>p.data[0].volume=-1,'FUGLE_VOLUME_INVALID'],
 ['unsafe volume',p=>p.data[0].volume=Number.MAX_VALUE,'FUGLE_VOLUME_INVALID'],
 ['invalid volume type',p=>p.data[0].volume='unknown','FUGLE_NUMBER_INVALID'],
 ['duplicate time',p=>p.data[1].date=p.data[0].date,'FUGLE_TIMESTAMP_INVALID'],
 ['13:30 is not a new hour bucket',p=>p.data[0].date=p.data[0].date.replace('09:00:00','13:30:00'),'FUGLE_SESSION_ALIGNMENT_INVALID'],
 ['future candle',p=>p.data[0].date='2030-01-02T09:00:00+08:00','FUGLE_HISTORICAL_BAR_INCOMPLETE'],
 ['wrong symbol',p=>p.symbol='6488','FUGLE_IDENTITY_INVALID'],
 ['wrong timeframe',p=>p.timeframe='5','FUGLE_IDENTITY_INVALID'],
 ['bad OHLC',p=>p.data[0].high=1,'INTRADAY_BAR_INVALID'],
 ['outside requested dates',p=>p.data[0].date='2020-01-02T09:00:00+08:00','FUGLE_DATE_RANGE_INVALID'],
])test(label+' rejected; no cache publication',async()=>{
 let calls=0;await withMock({},async(route,state)=>{
  const r=await route.GET(request());const b=await r.json();assert.equal(r.status,503);
  // Canonical validation reasons may be deliberately reduced to a safe schema code.
  assert.ok(b.errorCode===code||b.errorCode==='FUGLE_SCHEMA_INVALID',b.errorCode);
  assert.equal(state.cache.has('intraday60:2330'),false);assert.equal(calls,2);
 },async url=>{calls++;if(String(url).includes('yahoo'))return new Response('',{status:429});const p=payload();mutate(p);return Response.json(p);});
});
test('fresh trusted Fugle cache suppresses both providers even forced refresh',async()=>{
 await withMock({},async(route,state)=>{
  const snapshot=f.normalizeFugle60m(payload(),'2330','上市');
  state.cache.set('intraday60:2330',{data:snapshot,updatedAt:Date.now()-6*60000});
  const response=await route.GET(request(true));assert.equal(response.status,200);assert.equal((await response.json()).cacheStatus,'snapshot');assert.equal(state.writes.length,0);
 },async()=>assert.fail('fresh Fugle TTL must apply even Yahoo is primary'));
});
test('stale trusted cache may schedule one Fugle fallback despite Yahoo cooldown',async()=>{
 let calls=0;await withMock({},async(route,state)=>{
  const snapshot=f.normalizeFugle60m(payload(),'2330','上市');snapshot.fetchedAt='2020-01-01T00:00:00Z';
  state.cache.set('intraday60:2330',{data:snapshot,updatedAt:Date.now()-3600000});state.cache.set('intraday:provider-backoff',cooling());
  const response=await route.GET(request()),body=await response.json();assert.equal(response.status,200);assert.equal(body.needsRefresh,true);
  await Promise.all(state.waits);assert.equal(calls,1);assert.notEqual(state.cache.get('intraday60:2330').data.fetchedAt,snapshot.fetchedAt);
 },async url=>{calls++;assert.match(String(url),/api\.fugle\.tw/);return Response.json(payload());});
});
test('failed fallback preserves trusted stale cache and shows explicit failure',async()=>{
 await withMock({},async(route,state)=>{
  const snapshot=f.normalizeFugle60m(payload(),'2330','上市');snapshot.fetchedAt='2020-01-01T00:00:00Z';
  state.cache.set('intraday60:2330',{data:snapshot,updatedAt:Date.now()-3600000});state.cache.set('intraday:provider-backoff',cooling());
  const r=await route.GET(request(true)),b=await r.json();assert.equal(r.status,200);assert.equal(b.stale,true);assert.equal(b.refreshFailed,true);assert.equal(b.providerHttpStatus,403);
  assert.equal(state.cache.get('intraday60:2330').data,snapshot);
 },async()=>new Response('',{status:403}));
});
test('mismatched cached symbol cannot be returned as this stock',async()=>{
 await withMock({},async(route,state)=>{
  const snapshot=f.normalizeFugle60m(payload(),'2330','上市');snapshot.symbol='6488';
  state.cache.set('intraday60:2330',{data:snapshot,updatedAt:Date.now()});state.cache.set('intraday:provider-backoff',cooling());
  const response=await route.GET(request());assert.equal(response.status,200);assert.equal((await response.json()).symbol,'2330');
 },async()=>Response.json(payload()));
});
test('older fallback cannot overwrite a newer trusted snapshot',async()=>{
 await withMock({},async(route,state)=>{
  const snapshot=f.normalizeFugle60m(payload(),'2330','上市');snapshot.fetchedAt='2020-01-01T00:00:00Z';
  state.cache.set('intraday60:2330',{data:snapshot,updatedAt:Date.now()-3600000});state.cache.set('intraday:provider-backoff',cooling());
  const response=await route.GET(request(true)),body=await response.json();
  assert.equal(response.status,200);assert.equal(body.stale,true);assert.equal(body.errorCode,'FUGLE_PUBLICATION_REJECTED');
  assert.equal(state.cache.get('intraday60:2330').data,snapshot);
 },async()=>{const p=payload();p.data=p.data.slice(0,-5);return Response.json(p);});
});
test('Locked guard and protected upstream remain before local provider fallback',async()=>{
 await withMock({STOCK_LENS_MODE:'locked'},async(route,state)=>{state.memberAllowed=false;assert.equal((await route.GET(request())).status,401)},async()=>assert.fail('unauthorized provider access'));
 await withMock({PREMIUM_DATA_UPSTREAM:'protected-channel'},async(route,state)=>{
  state.upstream=f.normalizeFugle60m(payload(),'2330','上市');assert.equal((await route.GET(request())).status,200);assert.equal(state.upstreamCalls,1);
 },async()=>assert.fail('do not bypass upstream'));
});
test('single-attempt adapter does not retry timeout/network/5xx',async()=>{
 for(const mode of ['timeout','network','500']){
  let calls=0,sleeps=0;
  const result=await f.requestFugle60m({key:'synthetic-test-placeholder',symbol:'2330',market:'上市',maxAttempts:1,historyDays:27,
   sleep:async()=>{sleeps++;},fetcher:async()=>{calls++;if(mode==='500')return new Response('',{status:500});throw mode==='timeout'?new DOMException('simulated','TimeoutError'):new TypeError('simulated');}});
  assert.equal(result.ok,false);assert.equal(calls,1);assert.equal(sleeps,0);
 }
});
test('Fugle redirect is visible and refused without following or retrying',async()=>{
 let calls=0;
 const result=await f.requestFugle60m({key:'synthetic-test-placeholder',symbol:'2330',market:'上市',maxAttempts:1,historyDays:27,
  fetcher:async(url,init)=>{calls++;assert.equal(init.redirect,'manual');return new Response(null,{status:302,headers:{Location:'https://untrusted.invalid/'}});}});
 assert.equal(result.ok,false);assert.equal(result.retry.httpStatus,302);assert.equal(result.reason,'FUGLE_HTTP_ERROR');assert.equal(calls,1);
});
test('Yahoo redirect is refused and cannot activate the 429-only Fugle fallback',async()=>{
 let calls=0;await withMock({},async route=>{const r=await route.GET(request()),b=await r.json();assert.equal(r.status,503);assert.equal(b.providerHttpStatus,302);assert.equal(calls,1);},
  async(url,init)=>{calls++;assert.match(String(url),/yahoo/);assert.equal(init.redirect,'manual');return new Response(null,{status:302,headers:{Location:'https://untrusted.invalid/'}});});
});
test('authorized Locked reader uses protected Source once and then its validated cache',async()=>{
 await withMock({STOCK_LENS_MODE:'locked',PREMIUM_DATA_UPSTREAM:'protected-channel'},async(route,state)=>{
  state.memberAllowed=true;state.upstream=f.normalizeFugle60m(payload(),'2330','上市');
  const first=await route.GET(request());assert.equal(first.status,200);assert.equal((await first.json()).source,'fugle');
  assert.equal(state.memberChecks,1);assert.equal(state.upstreamCalls,1);
  const second=await route.GET(request());assert.equal(second.status,200);assert.equal((await second.json()).cacheStatus,'snapshot');
  assert.equal(state.memberChecks,2);assert.equal(state.upstreamCalls,1);
 },async()=>assert.fail('Locked must not consume a second provider request'));
});
