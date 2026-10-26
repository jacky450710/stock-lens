import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
async function load(entry='worker/index.ts',spy=false){
 const result=await build({entryPoints:[entry],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'isolation',setup(b){
  b.onResolve({filter:/^vinext\/server\/app-router-entry$/},()=>({path:'product-ui',namespace:'mock'}));
  b.onResolve({filter:/^cloudflare:workers$/},args=>(args.importer.endsWith('/source-reader-runtime.ts')||args.importer.endsWith('/source-update-host.ts'))?{path:'runtime',namespace:'mock'}:{path:resolve('lib/source-reader-runtime.ts')});
  if(spy)b.onResolve({filter:/market-readonly-inspection$/},()=>({path:'inspection',namespace:'mock'}));
  b.onLoad({filter:/.*/,namespace:'mock'},({path})=>({contents:path==='product-ui'?`export default {async fetch(req,env){if(Object.keys(env).join(',')!=='ASSETS')throw Error('RAW_BINDING_LEAK');globalThis.__uiCalls=(globalThis.__uiCalls||0)+1;return new Response('<html>existing UI</html>',{headers:{'Content-Type':'text/html'}})}}`:path==='runtime'?'export const env=globalThis.__isolationEnv; export function waitUntil(){throw Error("UNEXPECTED_BACKGROUND")}':'export async function readonlyMarketInspection(req){globalThis.__inspectionCalls++;return Response.json({allowed:true});}',loader:'js'}));
 }}]});
 const module=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64')+'#'+crypto.randomUUID());
 if(entry!=='worker/index.ts')return module;
 // Workers always supplies bindings; reproduce that invocation contract.
 return {...module,default:{...module.default,fetch:(request,bindings=globalThis.__isolationEnv,ctx={})=>module.default.fetch(request,bindings,ctx)}};
}
const base={STOCK_LENS_MODE:'unlocked',DATA_JOB_OWNER_PRIVATE:'1',PREMIUM_READONLY_INSPECT_ENABLED:'1'};
const origin='https://source.invalid';
const urls=['inventory','price%3ATPEx&date=2026-10-12','institutional%3ATPEx&date=2026-10-14','derived%3Amarket'].map(x=>origin+'/internal/data-update?operation=inspect-readonly&dataset='+x);
test('real entry rejects every legacy HTTP family before binding access, upstream or background work; module initialization is inert',async()=>{
 const old=fetch;let network=0;globalThis.fetch=()=>{network++;throw Error('UNEXPECTED_FETCH')};
 globalThis.__isolationEnv={...base};Object.defineProperty(globalThis.__isolationEnv,'DB',{get(){throw Error('UNEXPECTED_BINDING_ACCESS')}});
 try{const {default:worker}=await load();
  const paths=['/api/data-refresh','/api/admin/data-update','/internal/data-update','/internal/data-update?operation=inspect','/internal/data-update?operation=replay-last-batch','/internal/trusted-market-snapshot','/internal/premium-data','/mcp','/internal/etf-backfill','/api/member','/api/admin/members','/admin','/account','/_vinext/image?url=test'];
  for(const path of paths)for(const method of ['GET','POST','PUT','PATCH','DELETE','OPTIONS','HEAD']){
   const response=await worker.fetch(new Request(origin+path,{method}),{}, {waitUntil(){throw Error('UNEXPECTED_BACKGROUND')}});
   assert.equal(response.status,path==='/api/data-refresh'&&method!=='POST'?405:503,method+' '+path);
  }
  for(const flag of ['0','1']){globalThis.__isolationEnv.SOURCE_UPDATER_ENABLED=flag;await worker.scheduled({}, globalThis.__isolationEnv,{waitUntil(){throw Error('UNEXPECTED_SCHEDULE')}});}
  assert.deepEqual(Object.keys(worker).sort(),['fetch','scheduled']);assert.equal(network,0);
 }finally{globalThis.fetch=old}
});
test('Reader-only entry rejects all historical inspections regardless of inspection flag, date or Origin',async()=>{
 globalThis.__isolationEnv={...base};globalThis.__inspectionCalls=0;const {default:worker}=await load('worker/index.ts',true);
 for(const url of urls)assert.equal((await worker.fetch(new Request(url))).status,503);
 assert.equal(globalThis.__inspectionCalls,0);
 for(const url of [urls[0]+'&date=2026-10-12',urls[1].replace('2026-10-12','2026-10-13'),urls[2].replace('2026-10-14','2026-10-15'),urls[0]+'&dataset=inventory',urls[0]+'&refresh=1',urls[0].replace('inspect-readonly','inspect'),urls[0].replace('dataset=inventory','dataset=members')])assert.equal((await worker.fetch(new Request(url))).status,503);
 for(const method of ['POST','PUT','DELETE'])assert.equal((await worker.fetch(new Request(urls[0],{method}))).status,503);
 assert.equal((await worker.fetch(new Request(urls[0],{headers:{origin:'https://foreign.invalid'}}))).status,503);
 for(const mode of [undefined,'','locked','Unlocked']){globalThis.__isolationEnv.STOCK_LENS_MODE=mode;assert.equal((await worker.fetch(new Request(urls[0]))).status,503);}
 assert.equal(globalThis.__inspectionCalls,0);
});
test('default-disabled real entry performs no binding access or external request',async()=>{
 const old=fetch;globalThis.fetch=()=>{throw Error('UNEXPECTED_FETCH')};globalThis.__isolationEnv={...base,PREMIUM_READONLY_INSPECT_ENABLED:'0'};Object.defineProperty(globalThis.__isolationEnv,'DB',{get(){throw Error('UNEXPECTED_DB')}});
 try{const {default:worker}=await load();for(const url of urls){const r=await worker.fetch(new Request(url));assert.equal(r.status,503);assert.equal((await r.json()).errorCode,'SOURCE_READONLY_DIAGNOSTIC_MODE');}}finally{globalThis.fetch=old}
});
test('D1 capability rejects every mutation/multi-statement/member read before raw binding is called',async()=>{
 let calls=0;const binding={prepare(sql){calls++;return {bind(){return this},first(){return {count:1}},all(){return {results:[]}}}}};
 const {sourceReadonlyDatabase}=await load('lib/source-readonly-database.ts'),db=sourceReadonlyDatabase(binding);
 for(const sql of ['INSERT INTO data_snapshots VALUES (?)','UPDATE data_snapshots SET payload=?','DELETE FROM data_snapshot_chunks','CREATE TABLE test(id)','DROP TABLE members','PRAGMA user_version=1','SELECT * FROM members','SELECT COUNT(*) AS count FROM data_snapshots; DELETE FROM data_snapshots','WITH x AS (SELECT 1) DELETE FROM data_snapshots'])assert.throws(()=>db.prepare(sql),/SOURCE_DIAGNOSTIC_WRITE_BLOCKED/);
 for(const method of ['batch','exec','dump','withSession'])assert.throws(()=>db[method]([]),/SOURCE_DIAGNOSTIC_WRITE_BLOCKED/);
 assert.equal(calls,0);const statement=db.prepare('SELECT COUNT(*) AS count FROM data_snapshots');assert.equal(statement.first().count,1);
 assert.throws(()=>statement.run(),/SOURCE_DIAGNOSTIC_WRITE_BLOCKED/);assert.throws(()=>statement.raw(),/SOURCE_DIAGNOSTIC_WRITE_BLOCKED/);assert.equal(calls,1);
});
test('UI no longer submits needsRevalidation Writer; entry dispatches only homepage, never legacy APIs/jobs',async()=>{
 const ui=await readFile('components/stock/stock-home.tsx','utf8'),entry=await readFile('worker/index.ts','utf8');
 assert(!ui.includes("fetch('/api/data-refresh'"));
 assert(!/runUpdateStep|waitUntil\(|requireAdmin|premium-data-update|etfJobResponse/.test(entry));
 assert(!/queue\s*\(|alarm\s*\(/.test(entry));assert(entry.includes("url.pathname==='/'"));assert(entry.includes('handler.fetch(request,{ASSETS:bindings.ASSETS},ctx)'));
});
test('diagnostic packaging hook never copies SQL migrations or declares new storage',async()=>{
 const plugin=await readFile('build/sites-vite-plugin.ts','utf8'),manifest=JSON.parse(await readFile('.openai/hosting.json','utf8'));
 assert(!plugin.includes('drizzleSource'));assert(!/cp\([^\n]*drizzle/.test(plugin));
 assert.deepEqual(manifest,{d1:'DB',r2:null,project_id:'appgprj_6ac7d3e5dd448191a733e606cae4b7b2'});
});

test('real Worker exposes the default-off signed Reader while all update entries remain closed',async()=>{
 const previous=fetch;let reads=0,network=0;
 globalThis.fetch=input=>{assert(['https://www.twse.com.tw','https://openapi.twse.com.tw','https://mopsov.twse.com.tw'].includes(new URL(input).origin));network++;throw Error('SYNTHETIC_OFFICIAL_UNAVAILABLE')};
 const secret='synthetic-reader-entry-test-not-a-runtime-credential';
 const bars=Array.from({length:60},(_,i)=>({date:new Date(Date.UTC(2026,6,1+i)).toISOString().slice(0,10),open:100,high:102,low:99,close:101,volume:1000}));
 const stock={id:'2330',name:'Synthetic fixture',market:'上市',bars,analysis:{synthetic:true},source:'TWSE synthetic fixture'};
 globalThis.__isolationEnv={...base,PREMIUM_READONLY_INSPECT_ENABLED:'0',MARKET_READER_V2_ENABLED:'0',MARKET_READER_V2_SECRET:secret,DB:{prepare(sql){
  reads++;assert.match(sql,/^SELECT\b/);assert.doesNotMatch(sql,/\b(members|email_accounts|email_sessions|member_analyses)\b/);
  let args=[];return {bind(...v){args=v;return this},async first(){return args[0]==='stock:2330'?{payload:JSON.stringify(stock),data_date:bars.at(-1).date,updated_at:1}:null},async all(){return {results:[]}}};
 },batch(){throw Error('UNEXPECTED_WRITE')},exec(){throw Error('UNEXPECTED_WRITE')}}};
 try{
  const {default:worker}=await load(),p=await load('lib/market-reader-protocol.ts');
  const signed=async(resource,extra={})=>{const url=origin+p.MARKET_READER_PATH+'?resource='+resource+(resource==='stock'?'&symbol=2330&contract='+p.STOCK_ANALYSIS_CONTRACT:''),time=String(Date.now()),nonce=crypto.randomUUID();return new Request(url,{headers:{'X-Market-Reader-Client':p.MARKET_READER_CLIENT_ID,'X-Market-Reader-Time':time,'X-Market-Reader-Nonce':nonce,'X-Market-Reader-Signature':await p.readerMac(secret,p.readerRequestText(time,nonce,new URL(url).pathname+new URL(url).search)),...extra}})};
  let response=await worker.fetch(await signed('stock'));assert.equal(response.status,503);assert.equal((await response.json()).errorCode,'MARKET_READER_DISABLED');assert.equal(reads,0);
  globalThis.__isolationEnv.MARKET_READER_V2_ENABLED='1';
  for(const extra of [{},{'X-Market-Reader-Client':'wrong-site'},{'X-Market-Reader-Signature':'forged'}]){
   const req=Object.keys(extra).length?await signed('stock',extra):new Request(origin+p.MARKET_READER_PATH+'?resource=stock&symbol=2330');
   assert.equal((await worker.fetch(req)).status,403);assert.equal(reads,0);
  }
  assert.equal((await worker.fetch(new Request(origin+p.MARKET_READER_PATH,{method:'POST'}))).status,405);assert.equal(reads,0);
  const req=await signed('stock');response=await worker.fetch(req);assert.equal(response.status,200,await response.clone().text());
  const body=await response.text(),data=JSON.parse(body);assert.equal(data.data.id,'2330');assert.equal(data.data.bars.length,60);assert.equal(data.data.needsRevalidation,false);
  assert.equal(data.effectiveDate,bars.at(-1).date);assert.equal(data.clientSiteId,p.MARKET_READER_CLIENT_ID);
  assert(p.macEqual(response.headers.get('X-Market-Reader-Signature'),await p.readerMac(secret,req.headers.get('X-Market-Reader-Nonce')+'\n'+body)));assert(!body.includes(secret));
  const product=await worker.fetch(new Request(origin+'/api/stock?id=2330',{method:'POST',headers:{origin}}));
  assert.equal(product.status,200);const actual=await product.json();assert.equal(actual.id,'2330');assert.equal(actual.bars.length,60);assert.equal(product.headers.get('X-Stock-Lens-Read-Only'),'official-read-through-no-d1-writes');assert.equal(actual.analysisChargeable,false);
  assert.equal((await worker.fetch(new Request(origin+'/api/stock?id=2330',{method:'POST',headers:{origin:'https://foreign.invalid'}}))).status,403);
  assert.equal((await worker.fetch(new Request(origin+'/api/stock?id=2330',{method:'POST',headers:{origin},body:'{}'}))).status,403);
  const beforeReplay=reads;const replay=await worker.fetch(req);assert.equal(replay.status,403);assert.equal((await replay.json()).errorCode,'MARKET_READER_REPLAY_REJECTED');assert.equal(reads,beforeReplay);
  const after=reads;assert(after>0);
  for(const path of ['/api/data-refresh','/api/admin/data-update','/internal/data-update?operation=step','/internal/premium-data','/api/member'])assert.equal((await worker.fetch(new Request(origin+path,{method:'POST'}))).status,503);
  await worker.scheduled();assert.equal(reads,after);assert(network>0&&network<=24,'only bounded official read attempts');
 }finally{globalThis.fetch=previous}
});

test('Source runtime capability denies direct binding writes and sensitive reads even from transitive libraries',async()=>{
 let calls=0;globalThis.__isolationEnv={DB:{prepare(){calls++;return {bind(){return this},first(){return {count:1}},all(){return {results:[]}}}}},FUGLE_API_KEY:'synthetic-must-not-be-visible',PREMIUM_DATA_SYNC_KEY:'synthetic-must-not-be-visible',STOCK_LENS_MODE:'unlocked'};
 const {env,readerDatabase,waitUntil}=await load('lib/source-reader-runtime.ts');
 assert.equal(env.FUGLE_API_KEY,undefined);assert.equal(env.PREMIUM_DATA_SYNC_KEY,undefined);assert.equal(env.STOCK_LENS_MODE,'unlocked');assert.throws(()=>waitUntil(Promise.resolve()),/CAPABILITY_DENIED/);
 const db=readerDatabase(globalThis.__isolationEnv.DB);
 for(const sql of ['SELECT * FROM members','SELECT * FROM email_accounts','SELECT * FROM email_sessions','SELECT 1; DELETE FROM data_snapshots','INSERT INTO data_snapshots VALUES (?)','UPDATE data_snapshots SET payload=?','DELETE FROM data_snapshots','PRAGMA user_version=1'])assert.throws(()=>db.prepare(sql),/CAPABILITY_DENIED/);
 for(const method of ['batch','exec','withSession','dump'])assert.throws(()=>db[method]([]),/CAPABILITY_DENIED/);
 assert.equal(calls,0);const statement=db.prepare('SELECT COUNT(*) AS count FROM data_snapshots');assert.equal(statement.first().count,1);assert.throws(()=>statement.run(),/CAPABILITY_DENIED/);assert.equal(calls,1);
});


test('homepage and asset GET restore existing UI; private write/member routes and server actions remain denied',async()=>{
 globalThis.__isolationEnv={...base};Object.defineProperty(globalThis.__isolationEnv,'DB',{get(){throw Error('UNEXPECTED_DB')}});
 globalThis.__uiCalls=0;let assets=0;const bindings={ASSETS:{fetch:async()=>{assets++;return new Response('asset')}},DB:{},SECRET:'synthetic-not-forwarded'};
 const {default:worker}=await load();
 const response=await worker.fetch(new Request(origin+'/'),bindings,{});assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/text\/html/);assert.match(await response.text(),/existing UI/);assert.equal(globalThis.__uiCalls,1);
 assert.equal((await worker.fetch(new Request(origin+'/',{method:'POST'}),bindings,{})).status,503);
 for(const path of ['/assets/index-abc.js','/assets/styles-abc.css','/favicon.svg','/sw.js','/manifest.webmanifest'])assert.equal((await worker.fetch(new Request(origin+path),bindings,{})).status,200);
 for(const path of ['/writer-verification.js','/.env','/assets/secret.json','/assets/a.js/../admin','/account','/admin','/api/unknown'])assert.equal((await worker.fetch(new Request(origin+path),bindings,{})).status,503);
 assert.equal(assets,5);assert.equal(globalThis.__uiCalls,1);
 const mode=await worker.fetch(new Request(origin+'/api/mode'));assert.deepEqual(await mode.json(),{mode:'unlocked'});
 const search=await worker.fetch(new Request(origin+'/api/search'));assert.equal(search.status,200);assert((await search.json()).stocks.some(s=>s.id==='2330'));
 const invalid=await worker.fetch(new Request(origin+'/api/stock?id=secret',{method:'POST',headers:{origin}}));assert.equal(invalid.status,400);
 globalThis.__isolationEnv.STOCK_LENS_MODE='locked';assert.equal((await worker.fetch(new Request(origin+'/'),bindings,{})).status,503);
});
