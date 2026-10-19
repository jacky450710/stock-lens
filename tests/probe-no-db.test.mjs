import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {build} from 'esbuild';
import {loadTS} from './load-ts.mjs';
import {loadRuntime} from './v2-runtime.mjs';
const target='appgprj_6ad569d4c89c8191a573bd4568f3bcda';
const synthetic=await loadTS('probe/synthetic-market.ts');
const canonical=await loadTS('lib/intraday-candles.ts');
const analysis=await loadTS('lib/cdp-resonance.ts');
globalThis.__v2env=new Proxy({},{get(_,key){if(key==='DB')throw Error('PROBE_MUST_NOT_ACCESS_DATABASE');return undefined;}});
let routed=0,external=0;
globalThis.fetch=async()=>{external++;throw Error('NO_EXTERNAL_REQUESTS');};
const built=await build({entryPoints:['worker/index.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'probe-worker',setup(b){b.onResolve({filter:/^vinext\/server\/app-router-entry$/},()=>({path:'router',namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export default {async fetch(){globalThis.__probeRoutes++;return new Response("application")}}',loader:'js'}));}}]});
globalThis.__probeRoutes=0;
const worker=(await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'))).default;
const forbidden=new Proxy({},{get(){throw Error('UNEXPECTED_BINDING_OR_BACKGROUND_ACCESS');}});

test('only authorized Probe target, no bindings and no packaged migrations',()=>{
 assert.deepEqual(JSON.parse(readFileSync('.openai/hosting.json')),{project_id:target,d1:null,r2:null});
 assert(!existsSync('dist/.openai/drizzle'));
 const config=JSON.parse(readFileSync('dist/server/wrangler.json'));
 for(const key of ['d1_databases','r2_buckets','kv_namespaces'])assert.equal(config[key]?.length||0,0,key);
 assert.equal(config.triggers?.crons?.length||0,0);
});
test('Worker rejects every API/membership/internal route and non-GET action without environment or router access',async()=>{
 for(const path of ['/api','/api/member','/api/mode','/api/stock?id=2330','/api/intraday?id=2330','/api/admin/members','/api/unknown','/account','/admin','/internal/data-update','/internal/trusted-market-snapshot','/mcp','/%61pi/member']){
  for(const method of ['GET','POST','HEAD','OPTIONS','DELETE']){
   const response=await worker.fetch(new Request('https://probe.invalid'+path,{method}),forbidden,forbidden);
   assert.equal(response.status,503,path);assert(!response.headers.has('Set-Cookie'));
  }
 }
 assert.equal((await worker.fetch(new Request('https://probe.invalid/',{method:'POST'}),forbidden,forbidden)).status,503);
 assert.equal(globalThis.__probeRoutes,0);assert.equal(external,0);
 await worker.scheduled({},forbidden,forbidden);
});
test('application response prohibits browser external connections, forms and public caching',async()=>{
 const response=await worker.fetch(new Request('https://probe.invalid/'),forbidden,forbidden);
 assert.equal(response.status,200);assert.equal(globalThis.__probeRoutes,1);
 assert.match(response.headers.get('Content-Security-Policy'),/connect-src 'none'/);
 assert.match(response.headers.get('Content-Security-Policy'),/form-action 'none'/);
 assert.equal(response.headers.get('X-Stock-Lens-Test-Mode'),'synthetic-no-storage');
});
test('route-local boundaries also reject all API methods with zero runtime binding reads',async()=>{
 const access=await loadRuntime('lib/locked-request-access.ts');
 for(const path of Object.keys(access.LOCKED_API_POLICY)){
  if(!existsSync('app'+path+'/route.ts'))continue;
  const route=await loadRuntime('app'+path+'/route.ts');
  for(const method of ['GET','POST'])if(route[method])assert.equal((await route[method](new Request('https://probe.invalid'+path+'?id=2330',{method}))).status,503);
 }
 assert.equal(external,0);
});
test('synthetic UI data supports real existing MA60/candle validators while membership stays disabled',async()=>{
 for(const symbol of ['2330','2454','3324']){
  const snapshot=synthetic.demoIntraday(symbol);canonical.assertIntradayPublication(snapshot);
  assert(snapshot.bars.length>=60);assert(Number.isFinite(analysis.hourlyIndicators(snapshot.bars).ma.MA60.at(-1)));
  assert.match(snapshot.source,/合成測試行情/);
 }
 for(const path of ['/api/member','/api/admin/members','/api/data-refresh'])assert.equal((await synthetic.syntheticFetch(path,{method:'POST'})).status,503);
 await assert.rejects(()=>synthetic.syntheticFetch('https://api.fugle.tw/test'),/NETWORK_DISABLED/);
 assert.equal(external,0);
});
