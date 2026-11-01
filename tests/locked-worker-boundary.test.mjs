import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {securityFixture} from './locked-security-fixture.mjs';
// Current PostgreSQL/Gateway membership; no legacy local-D1 account API.
const f=await securityFixture(),{env,req}=f,trial=await f.signup('worker@synthetic.invalid');
let routes=0,background=0;
globalThis.__testRouter={async fetch(){routes++;return new Response('synthetic-router');}};
const r=await build({entryPoints:['worker/index.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'worker-boundary',setup(b){
 b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'isolated'}));
 b.onResolve({filter:/^vinext\/server\/app-router-entry$/},()=>({path:'router',namespace:'isolated'}));
 b.onResolve({filter:/^vinext\/server\/image-optimization$/},()=>({path:'image',namespace:'isolated'}));
 b.onLoad({filter:/.*/,namespace:'isolated'},args=>({loader:'js',contents:args.path==='env'?'export const env=globalThis.__v2env;export function waitUntil(){throw Error("UNEXPECTED_WAIT_UNTIL")}':args.path==='router'?'export default globalThis.__testRouter':'export const DEFAULT_DEVICE_SIZES=[];export const DEFAULT_IMAGE_SIZES=[];export function handleImageOptimization(){throw Error("UNEXPECTED_IMAGE")}'}));
}}]});
const beforeImport=await f.footprint(),beforeCalls=f.operations.length;
const worker=(await import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].text).toString('base64'))).default;
const ctx={waitUntil(){background++;},passThroughOnException(){throw Error('FAIL_OPEN');}};
test.after(()=>f.close());
async function deny(request,status,{noGateway=false}={}){const before={...await f.footprint(),routes,background},calls=f.operations.length;const response=await worker.fetch(request,env,ctx);assert.equal(response.status,status,await response.clone().text());assert.deepEqual({...await f.footprint(),routes,background},before);if(noGateway)assert.equal(f.operations.length,calls);return response;}
test('module import and scheduled callback do not initialize D1 or background jobs',async()=>{assert.deepEqual(await f.footprint(),beforeImport);assert.equal(f.operations.length,beforeCalls);await worker.scheduled({},env,ctx);assert.equal(background,0);assert.equal(routes,0);assert.equal(f.operations.length,beforeCalls);});
test('actual Worker rejects invalid modes before router, Gateway, Source or D1',async()=>{try{for(const mode of [undefined,'','LOCKED','locked ','unlocked']){env.STOCK_LENS_MODE=mode;for(const path of ['/','/api/member','/api/mode','/api/stock?id=2330','/api/data-refresh','/internal/data-update','/internal/trusted-market-snapshot','/internal/premium-data-export','/mcp'])await deny(req(path),503,{noGateway:true});}}finally{env.STOCK_LENS_MODE='locked';}});
test('anonymous APIs deny access; disabled internal/Writer shortcuts never reach the router',async()=>{for(const path of ['/api/stock?id=2330','/api/intraday?id=2330','/api/market-heatmap?refresh=1','/api/market-flow?refresh=1','/api/institutional-anomaly?refresh=1&twseDate=2026-10-16','/api/stock-summary?id=2330','/api/data-refresh','/api/admin/data-update','/admin','/admin/'])await deny(req(path),401,{noGateway:true});for(const path of ['/internal/data-update','/internal/etf-backfill','/mcp'])await deny(req(path),503,{noGateway:true});});
test('regular members and forged admin headers cannot start privileged jobs',async()=>{for(const path of ['/api/data-refresh','/api/admin/data-update'])await deny(req(path,trial.tokenCookie,'POST',null,{'x-role':'admin'}),403);for(const path of ['/internal/data-update','/internal/etf-backfill','/mcp'])await deny(req(path,trial.tokenCookie,'POST',null,{'x-role':'admin'}),503,{noGateway:true});await deny(req('/admin',trial.tokenCookie,'GET',null,{'x-role':'admin'}),403);await deny(req('/api/market-heatmap?refresh=1',trial.tokenCookie,'POST'),403);for(const path of ['/api/market-flow?refresh=1','/api/institutional-anomaly?refresh=1&twseDate=2026-10-16'])await deny(req(path,trial.tokenCookie),403);});
test('public auth/mode entry reaches router only with valid Locked configuration',async()=>{const before=routes;for(const path of ['/api/member','/api/mode'])assert.equal((await worker.fetch(req(path),env,ctx)).status,200);assert.equal(routes,before+2);});
test('direct sync/export entry stays disabled even with forged service headers',async()=>{for(const path of ['/internal/trusted-market-snapshot','/internal/premium-data-export'])await deny(req(path,'','GET',null,{'x-role':'admin','x-market-reader-signature':'forged'}),503,{noGateway:true});});
