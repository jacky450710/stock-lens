import {build} from 'esbuild';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {runtime} from './v2-runtime.mjs';
/** Isolated read-only Source harness. No Writer secret, recovery proof, setup DDL, or updater operations. */
export async function readonlyReaderHarness(){
 const sqlite=runtime(),vars=globalThis.__v2env;
 Object.assign(vars,{STOCK_LENS_MODE:'unlocked',DATA_JOB_OWNER_PRIVATE:'1',SOURCE_UPDATER_ENABLED:'0',MARKET_READER_V2_ENABLED:'1',MARKET_READER_V2_SECRET:'synthetic-reader-test-not-a-runtime-secret'});
 const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'ts',contents:"export * from './lib/market-reader-protocol';export {marketReaderResponse} from './lib/market-reader-source';export {env as scopedEnv} from './lib/source-reader-runtime';"},bundle:true,format:'esm',platform:'node',write:false,plugins:[{name:'actual-production-readonly-scope',setup(b){b.onResolve({filter:/^cloudflare:workers$/},a=>a.importer.endsWith('/source-reader-runtime.ts')||a.importer.endsWith('/source-update-host.ts')?{path:'raw',namespace:'host'}:{path:resolve('lib/source-reader-runtime.ts')});b.onLoad({filter:/.*/,namespace:'host'},()=>({contents:'export const env=globalThis.__v2env;'}));}}]});
 const m=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64')+'#'+crypto.randomUUID());
 return {sqlite,vars,m};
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
