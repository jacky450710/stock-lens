import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {runtime,loadRuntime} from './v2-runtime.mjs';
import {loadTS} from './load-ts.mjs';
const {parseYahooIntraday}=await loadTS('lib/intraday-candles.ts');
const policy=await loadTS('lib/intraday-source-policy.ts');
async function context(vars={}){
 const sqlite=runtime();Object.assign(globalThis.__v2env,{STOCK_LENS_MODE:'unlocked',FUGLE_API_KEY:'LOCAL-TEST-ONLY'},vars);
 const built=await build({entryPoints:['app/api/intraday/route.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'safe-hold-runtime',setup(b){b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export const env=globalThis.__v2env; export function waitUntil(){throw Error("background refresh forbidden in safe hold")}'}));}}]});
 const route=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64')+'#'+crypto.randomUUID());
 return {sqlite,route,store:await loadRuntime('lib/server-snapshot.ts',true)};
}
function trusted(){
 const timestamp=Array.from({length:54},(_,n)=>(Date.parse('2026-10-13T09:00:00+08:00')+n*300000)/1000);
 const quote=Object.fromEntries(['open','high','low','close','volume'].map(k=>[k,timestamp.map(()=>({open:100,high:101,low:99,close:100,volume:1000})[k])]));
 return parseYahooIntraday({chart:{result:[{meta:{symbol:'2330.TW',currency:'TWD',exchangeTimezoneName:'Asia/Taipei',dataGranularity:'5m'},timestamp,indicators:{quote:[quote]}}]}},'2330','上市');
}
test('operational hold is explicit and shared by server/client',()=>{assert.equal(policy.INTRADAY_SAFE_HOLD,true);});
for(const upstream of [false,true])test(`missing 60m: ${upstream?'Locked transport configuration':'Source'} never fetches or retries, including forced refresh`,async()=>{
 const {sqlite,route}=await context(upstream?{PREMIUM_DATA_UPSTREAM:'https://example.test'}:{}),original=globalThis.fetch;
 try{globalThis.fetch=async()=>assert.fail('no provider/upstream network permitted');
  for(const suffix of ['','&refresh=1','&refresh=1']){const r=await route.GET(new Request('https://local.test/api/intraday?id=2330'+suffix));assert.equal(r.status,503);const v=await r.json();assert.deepEqual(v.bars,[]);assert.equal(v.error,'資料來源暫不可用');assert.equal(v.autoRetry,false);assert.equal(v.safeHold,true);}
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM data_snapshots').get().n,0);
 }finally{globalThis.fetch=original;sqlite.close();}
});
test('validated cache is retained unchanged; forced refresh cannot cause source writes or fabricate candles',async()=>{
 const {sqlite,route,store}=await context(),original=globalThis.fetch;
 try{const s=trusted();await store.writeSnapshot('intraday60:2330',s,s.dataDate);const before=sqlite.prepare('SELECT * FROM data_snapshots ORDER BY key').all();
 globalThis.fetch=async()=>assert.fail('no outbound traffic permitted');
 const r=await route.GET(new Request('https://local.test/api/intraday?id=2330&refresh=1'));assert.equal(r.status,200);const v=await r.json();assert.deepEqual(v.bars,s.bars);assert.equal(v.source,s.source);assert.equal(v.stale,true);assert.equal(v.needsRefresh,false);assert.equal(v.autoRetry,false);assert.deepEqual(sqlite.prepare('SELECT * FROM data_snapshots ORDER BY key').all(),before);
 }finally{globalThis.fetch=original;sqlite.close();}
});
test('Locked membership guard still rejects unauthenticated cache reads before safe-hold response',async()=>{
 const {sqlite,route}=await context({STOCK_LENS_MODE:'locked'}),original=globalThis.fetch;
 try{globalThis.fetch=async()=>assert.fail('no network');assert.equal((await route.GET(new Request('https://local.test/api/intraday?id=2330'))).status,401);}finally{globalThis.fetch=original;sqlite.close();}
});
test('unknown symbol is still rejected without outbound requests',async()=>{
 const {sqlite,route}=await context();try{assert.equal((await route.GET(new Request('https://local.test/api/intraday?id=not-a-stock'))).status,400);}finally{sqlite.close();}
});
test('client safe-hold returns before polling, bounds cache read and hides provider retry control',()=>{
 const ui=readFileSync('preview/midnight-f1.tsx','utf8');assert.match(ui,/if\(INTRADAY_SAFE_HOLD\)\{void read\(\);return\(\)=>\{live=false;\};\}/);assert.ok(ui.indexOf('if(INTRADAY_SAFE_HOLD){void read()')<ui.indexOf('const timer=setInterval'));assert.match(ui,/AbortSignal\.timeout\(5000\)/);assert.match(ui,/!model\.bars\.length&&!INTRADAY_SAFE_HOLD&&<button/);assert.match(ui,/資料來源暫不可用/);
});
