import {build} from 'esbuild';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {runtime} from './v2-runtime.mjs';
export async function persistenceHarness(){
 const sqlite=runtime();sqlite.exec('CREATE TABLE IF NOT EXISTS market_snapshot_jobs(id TEXT PRIMARY KEY,lease_until INTEGER NOT NULL,payload TEXT NOT NULL)');
 const vars=globalThis.__v2env;
 Object.assign(vars,{STOCK_LENS_MODE:'unlocked',DATA_JOB_OWNER_PRIVATE:'1',SOURCE_UPDATER_ENABLED:'1',SOURCE_UPDATER_SECRET:'synthetic-writer-only-in-test-not-a-secret',MARKET_READER_V2_ENABLED:'1',MARKET_READER_V2_SECRET:'synthetic-reader-only-in-test-distinct-value'});
 const h='sha256:'+'a'.repeat(64);
 const proof=()=>JSON.stringify({projectId:'appgprj_6ac7d3e5dd448191a733e606cae4b7b2',scope:'source-market-data-v1',consistency:'all-writers-frozen',restore:'isolated-verified',cipherHash:h,schemaHash:h,contentHash:h,restoredContentHash:h,capturedAt:new Date(Date.now()-1000).toISOString(),expiresAt:new Date(Date.now()+3600000).toISOString()});
 vars.SOURCE_UPDATER_RECOVERY_PROOF=proof();
 const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'ts',contents:"export * from './lib/source-update-host';export * from './lib/source-update-context';export * from './lib/source-update-cycle';export * from './lib/source-update-health';export * from './lib/native-publication';export * from './lib/native-published-reader';export * from './lib/market-reader-protocol';export {marketReaderResponse} from './lib/market-reader-source';"},bundle:true,format:'esm',platform:'node',write:false,plugins:[{name:'actual-production-scope',setup(b){b.onResolve({filter:/^cloudflare:workers$/},a=>a.importer.endsWith('/source-reader-runtime.ts')||a.importer.endsWith('/source-update-host.ts')?{path:'raw',namespace:'host'}:{path:resolve('lib/source-reader-runtime.ts')});b.onLoad({filter:/.*/,namespace:'host'},()=>({contents:'export const env=globalThis.__v2env;'}));}}]});
 const m=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64')+'#'+crypto.randomUUID());
 async function step(dataset,date){vars.__testTick?.();const body=JSON.stringify({dataset,date}),headers={'Content-Type':'application/json','X-Source-Update-Client':m.SOURCE_UPDATE_CLIENT,'X-Source-Update-Time':String(Date.now()),'X-Source-Update-Nonce':crypto.randomUUID()};let r=new Request('https://source.invalid'+m.SOURCE_UPDATE_PATH,{method:'POST',headers,body});headers['X-Source-Update-Signature']=await m.updaterMac(vars.SOURCE_UPDATER_SECRET,m.updaterMessage(r,body));r=new Request(r,{headers});const response=await m.nativeSourceUpdate(r,vars);return {status:response.status,data:await response.json()};}
 async function complete(dataset,date,max=400){let steps=0,maxSql=0;for(;steps<max;steps++){const r=await step(dataset,date);if(r.status!==200||r.data.result.lastError)throw Error(JSON.stringify({status:r.status,lastError:r.data.result?.lastError,errorCode:r.data.errorCode}));maxSql=Math.max(maxSql,r.data.metrics.sqlStatements);if(r.data.result.status==='complete')return {steps:steps+1,maxSql,data:r.data};}throw Error('TEST_STEP_BOUND_EXCEEDED');}
 return {sqlite,vars,m,step,complete,proof};
}
export async function frozenLockedClient(vars){
 globalThis.__persistenceClient=vars;
 const entry=resolve('tests/fixtures/contracts/locked-v32-market-reader.source');
 const b=await build({entryPoints:[entry],bundle:true,format:'esm',platform:'node',write:false,plugins:[{name:'unchanged-v32-client',setup(p){
  p.onLoad({filter:/locked-v32-market-reader\.source$/},()=>({contents:readFileSync(entry,'utf8'),loader:'ts'}));
  p.onResolve({filter:/^\./},a=>{if(a.importer!==entry)return; if(a.path.includes('hosting.json'))return {path:'hosting',namespace:'client'};if(a.path==='./site-mode')return {path:'env',namespace:'client'};if(a.path==='./membership')return {path:'member',namespace:'client'};return {path:resolve('lib',a.path.replace(/^\.\//,''))+ (a.path.endsWith('.json')?'':'.ts')};});
  p.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'client'}));
  p.onLoad({filter:/.*/,namespace:'client'},a=>a.path==='hosting'?{contents:'{"project_id":"appgprj_6ad569d4c89c8191a573bd4568f3bcda"}',loader:'json'}:a.path==='member'?{contents:'export function canReadStock(){throw Error("MEMBER_OPERATION_FORBIDDEN")} export function finishAnalysis(){throw Error("MEMBER_OPERATION_FORBIDDEN")}'}:{contents:'export const env=globalThis.__persistenceClient;export const marketReaderEnvironment=()=>env;'});
 }}]});
 return import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
}
