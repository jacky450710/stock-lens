import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {runtime,loadRuntime} from './v2-runtime.mjs';
const db=runtime(),env=globalThis.__v2env;
const m=await loadRuntime('lib/membership.ts');
const trial=await m.createAccount('worker@synthetic.invalid','synthetic test password');
const cookie=(await m.createSession(trial.id)).split(';')[0];
let routes=0,fetches=0,background=0;globalThis.fetch=async()=>{fetches++;throw Error('NO_NETWORK');};
globalThis.__testRouter={async fetch(){routes++;return new Response('synthetic-router');}};
const r=await build({entryPoints:['worker/index.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'worker-boundary',setup(b){
 b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'isolated'}));
 b.onResolve({filter:/^vinext\/server\/app-router-entry$/},()=>({path:'router',namespace:'isolated'}));
 b.onResolve({filter:/^vinext\/server\/image-optimization$/},()=>({path:'image',namespace:'isolated'}));
 b.onLoad({filter:/.*/,namespace:'isolated'},args=>({loader:'js',contents:args.path==='env'?'export const env=globalThis.__v2env;export function waitUntil(){throw Error("UNEXPECTED_WAIT_UNTIL")}':args.path==='router'?'export default globalThis.__testRouter':'export const DEFAULT_DEVICE_SIZES=[];export const DEFAULT_IMAGE_SIZES=[];export function handleImageOptimization(){throw Error("UNEXPECTED_IMAGE")}'}));
}}]});
const worker=(await import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].text).toString('base64'))).default;
const ctx={waitUntil(){background++;},passThroughOnException(){throw Error('FAIL_OPEN');}};
const req=(path,c='',method='GET',headers={})=>new Request('https://locked.example'+path,{method,headers:{cookie:c,origin:'https://locked.example',...headers}});
const total=()=>Number(db.prepare('SELECT total_changes() n').get().n);
async function deny(request,status){const before={writes:total(),routes,fetches,background};const response=await worker.fetch(request,env,ctx);assert.equal(response.status,status);assert.deepEqual({writes:total(),routes,fetches,background},before);return response;}

test('actual Worker rejects invalid modes before router, services, background work and any D1 access',async()=>{
 const original=env.DB;env.DB={prepare(){throw Error('UNEXPECTED_D1');}};
 try{for(const mode of [undefined,'','LOCKED','locked ','unlocked']){env.STOCK_LENS_MODE=mode;
  for(const path of ['/','/api/member','/api/mode','/api/stock?id=2330','/api/data-refresh','/internal/data-update','/internal/trusted-market-snapshot','/internal/premium-data-export','/mcp'])await deny(req(path),503);
 }}finally{env.DB=original;env.STOCK_LENS_MODE='locked';}
});
test('actual Worker denies anonymous APIs, direct Admin and writer/job shortcuts with zero effects',async()=>{
 for(const path of ['/api/stock?id=2330','/api/intraday?id=2330','/api/market-heatmap?refresh=1','/api/market-flow?refresh=1','/api/institutional-anomaly?refresh=1&twseDate=2026-10-16','/api/stock-summary?id=2330','/api/data-refresh','/api/admin/data-update','/admin','/admin/','/internal/data-update','/internal/etf-backfill','/mcp'])await deny(req(path),path.startsWith('/internal/')||path==='/mcp'?503:401);
});
test('regular members and forged admin headers cannot start any privileged background job',async()=>{
 for(const path of ['/api/data-refresh','/api/admin/data-update','/internal/data-update','/internal/etf-backfill','/mcp'])await deny(req(path,cookie,'POST',{'x-role':'admin'}),path.startsWith('/internal/')||path==='/mcp'?503:403);
 await deny(req('/admin',cookie,'GET',{'x-role':'admin'}),403);
 for(const path of ['/api/market-heatmap?refresh=1','/api/market-flow?refresh=1','/api/institutional-anomaly?refresh=1&twseDate=2026-10-16'])await deny(req(path,cookie),403);
});
test('public auth/mode entry can reach router only with valid Locked configuration',async()=>{
 const before=routes;for(const path of ['/api/member','/api/mode'])assert.equal((await worker.fetch(req(path),env,ctx)).status,200);assert.equal(routes,before+2);
});
test('V2 disables direct sync/export even before existing signature guards',async()=>{
 const before={writes:total(),fetches,background};
 for(const path of ['/internal/trusted-market-snapshot','/internal/premium-data-export']){
  const response=await worker.fetch(req(path),env,ctx);assert.equal(response.status,503);
 }
 assert.deepEqual({writes:total(),fetches,background},before);
});

test('V2 scheduled entry is a no-op without any D1 access, network or background work',async()=>{const before={writes:total(),routes,fetches,background};await worker.scheduled({},env,ctx);assert.deepEqual({writes:total(),routes,fetches,background},before);});
