import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
async function load(entry='worker/index.ts',spy=false){
 const result=await build({entryPoints:[entry],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'isolation',setup(b){
  b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'runtime',namespace:'mock'}));
  if(spy)b.onResolve({filter:/market-readonly-inspection$/},()=>({path:'inspection',namespace:'mock'}));
  b.onLoad({filter:/.*/,namespace:'mock'},({path})=>({contents:path==='runtime'?'export const env=globalThis.__isolationEnv; export function waitUntil(){throw Error("UNEXPECTED_BACKGROUND")}':'export async function readonlyMarketInspection(req){globalThis.__inspectionCalls++;return Response.json({allowed:true});}',loader:'js'}));
 }}]});
 return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64')+'#'+crypto.randomUUID());
}
const base={STOCK_LENS_MODE:'unlocked',DATA_JOB_OWNER_PRIVATE:'1',PREMIUM_READONLY_INSPECT_ENABLED:'1'};
const origin='https://source.invalid';
const urls=['inventory','price%3ATPEx&date=2026-10-12','institutional%3ATPEx&date=2026-10-14','derived%3Amarket'].map(x=>origin+'/internal/data-update?operation=inspect-readonly&dataset='+x);
test('real entry rejects every legacy HTTP family before binding access, upstream or background work; module initialization is inert',async()=>{
 const old=fetch;let network=0;globalThis.fetch=()=>{network++;throw Error('UNEXPECTED_FETCH')};
 globalThis.__isolationEnv={...base};Object.defineProperty(globalThis.__isolationEnv,'DB',{get(){throw Error('UNEXPECTED_BINDING_ACCESS')}});
 try{const {default:worker}=await load();
  const paths=['/','/api/stock?id=2330','/api/stock?id=2330&secondary=1','/api/data-refresh','/api/admin/data-update','/internal/data-update','/internal/data-update?operation=inspect','/internal/data-update?operation=replay-last-batch','/internal/trusted-market-snapshot','/internal/premium-data','/mcp','/internal/etf-backfill','/api/market-flow?refresh=1','/api/market-heatmap?refresh=1','/api/member','/api/admin/members','/api/intraday?id=2330','/api/stock-news?id=2330','/_vinext/image?url=test'];
  for(const path of paths)for(const method of ['GET','POST','PUT','PATCH','DELETE','OPTIONS','HEAD']){
   const response=await worker.fetch(new Request(origin+path,{method}),{}, {waitUntil(){throw Error('UNEXPECTED_BACKGROUND')}});
   assert.equal(response.status,503,method+' '+path);
  }
  await worker.scheduled({}, {},{waitUntil(){throw Error('UNEXPECTED_SCHEDULE')}});
  assert.deepEqual(Object.keys(worker).sort(),['fetch','scheduled']);assert.equal(network,0);
 }finally{globalThis.fetch=old}
});
test('entry allows precisely four fixed-date inspections; rejects wrong dates, modes, methods, operations, duplicates and Origin',async()=>{
 globalThis.__isolationEnv={...base};globalThis.__inspectionCalls=0;const {default:worker}=await load('worker/index.ts',true);
 for(const url of urls)assert.equal((await worker.fetch(new Request(url))).status,200);
 assert.equal(globalThis.__inspectionCalls,4);
 for(const url of [urls[0]+'&date=2026-10-12',urls[1].replace('2026-10-12','2026-10-13'),urls[2].replace('2026-10-14','2026-10-15'),urls[0]+'&dataset=inventory',urls[0]+'&refresh=1',urls[0].replace('inspect-readonly','inspect'),urls[0].replace('dataset=inventory','dataset=members')])assert.equal((await worker.fetch(new Request(url))).status,503);
 for(const method of ['POST','PUT','DELETE'])assert.equal((await worker.fetch(new Request(urls[0],{method}))).status,503);
 assert.equal((await worker.fetch(new Request(urls[0],{headers:{origin:'https://foreign.invalid'}}))).status,403);
 for(const mode of [undefined,'','locked','Unlocked']){globalThis.__isolationEnv.STOCK_LENS_MODE=mode;assert.equal((await worker.fetch(new Request(urls[0]))).status,503);}
 assert.equal(globalThis.__inspectionCalls,4);
});
test('default-disabled real entry performs no binding access or external request',async()=>{
 const old=fetch;globalThis.fetch=()=>{throw Error('UNEXPECTED_FETCH')};globalThis.__isolationEnv={...base,PREMIUM_READONLY_INSPECT_ENABLED:'0'};Object.defineProperty(globalThis.__isolationEnv,'DB',{get(){throw Error('UNEXPECTED_DB')}});
 try{const {default:worker}=await load();for(const url of urls){const r=await worker.fetch(new Request(url));assert.equal(r.status,503);assert.equal((await r.json()).error,'READONLY_INSPECTION_DISABLED');}}finally{globalThis.fetch=old}
});
test('D1 capability rejects every mutation/multi-statement/member read before raw binding is called',async()=>{
 let calls=0;const binding={prepare(sql){calls++;return {bind(){return this},first(){return {count:1}},all(){return {results:[]}}}}};
 const {sourceReadonlyDatabase}=await load('lib/source-readonly-database.ts'),db=sourceReadonlyDatabase(binding);
 for(const sql of ['INSERT INTO data_snapshots VALUES (?)','UPDATE data_snapshots SET payload=?','DELETE FROM data_snapshot_chunks','CREATE TABLE test(id)','DROP TABLE members','PRAGMA user_version=1','SELECT * FROM members','SELECT COUNT(*) AS count FROM data_snapshots; DELETE FROM data_snapshots','WITH x AS (SELECT 1) DELETE FROM data_snapshots'])assert.throws(()=>db.prepare(sql),/SOURCE_DIAGNOSTIC_WRITE_BLOCKED/);
 for(const method of ['batch','exec','dump','withSession'])assert.throws(()=>db[method]([]),/SOURCE_DIAGNOSTIC_WRITE_BLOCKED/);
 assert.equal(calls,0);const statement=db.prepare('SELECT COUNT(*) AS count FROM data_snapshots');assert.equal(statement.first().count,1);
 assert.throws(()=>statement.run(),/SOURCE_DIAGNOSTIC_WRITE_BLOCKED/);assert.throws(()=>statement.raw(),/SOURCE_DIAGNOSTIC_WRITE_BLOCKED/);assert.equal(calls,1);
});
test('UI no longer submits needsRevalidation Writer; dedicated entry never dispatches product router/jobs',async()=>{
 const ui=await readFile('components/stock/stock-home.tsx','utf8'),entry=await readFile('worker/index.ts','utf8');
 assert(!ui.includes("fetch('/api/data-refresh'"));
 assert(!/runUpdateStep|waitUntil\(|handler\.fetch|requireAdmin|premium-data-update|etfJobResponse/.test(entry));
 assert(!/queue\s*\(|alarm\s*\(/.test(entry));
});
test('diagnostic packaging hook never copies SQL migrations or declares new storage',async()=>{
 const plugin=await readFile('build/sites-vite-plugin.ts','utf8'),manifest=JSON.parse(await readFile('.openai/hosting.json','utf8'));
 assert(!plugin.includes('drizzleSource'));assert(!/cp\([^\n]*drizzle/.test(plugin));
 assert.deepEqual(manifest,{d1:'DB',r2:null,project_id:'appgprj_6ac7d3e5dd448191a733e606cae4b7b2'});
});
