import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
const {build}=createRequire(process.cwd()+'/package.json')('esbuild');
const cfg={STOCK_LENS_MODE:'locked',LOCKED_V2_MEMBER_BACKEND:'supabase',LOCKED_V2_SITE_ID:'appgprj_6ad569d4c89c8191a573bd4568f3bcda',LOCKED_V2_MEMBER_GATEWAY_URL:'https://hjlsuzqnomxfqpskposg.supabase.co/functions/v1/locked-v2-member-gateway',LOCKED_V2_GATEWAY_SECRET:'synthetic-pages-gateway-test-secret'};globalThis.__lockedAssetEnv=cfg;
const result=await build({entryPoints:['worker/index.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'actual-locked-worker-with-router-boundary-fixtures',setup(b){
 b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'mock'}));
 b.onResolve({filter:/^vinext\/server\//},a=>({path:a.path,namespace:'mock'}));
 b.onResolve({filter:/^next\/server$/},()=>({path:'next',namespace:'mock'}));
 b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:a.path==='env'?'export const env=globalThis.__lockedAssetEnv; export function waitUntil(){throw Error("Unexpected background work");}':a.path==='next'?"import {createRequire} from 'node:module';const s=createRequire(process.cwd()+'/package.json')('next/server');export const NextRequest=s.NextRequest;export const NextResponse=s.NextResponse;":a.path.includes('image-optimization')?'export const DEFAULT_DEVICE_SIZES=[],DEFAULT_IMAGE_SIZES=[];export function handleImageOptimization(){throw Error("UNEXPECTED_IMAGE_ROUTE")}':'export default {fetch:async()=>new Response("SSR router has no static asset",{status:404})}',loader:'js'}));
}}]});
const {default:worker}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
let assetCalls=0;const bindings={ASSETS:{fetch:async()=>{assetCalls++;return new Response('/* fixture client module */',{headers:{'Content-Type':'application/javascript'}});}}};
const req=(path,method='GET')=>new Request('https://stock-lens-locked-jacky.pages.dev'+path,{method});
test('Locked Pages client JS/CSS/assets use ASSETS instead of SSR router',async()=>{for(const p of ['/assets/member-portal-abc123.js','/assets/app-abc123.css','/manifest.webmanifest'])assert.equal((await worker.fetch(req(p),bindings,{})).status,200);assert.equal(assetCalls,3);});
test('asset dispatch does not admit APIs, internal routes, arbitrary files or writes',async()=>{const before=assetCalls;assert.equal((await worker.fetch(req('/assets/app.js','POST'),bindings,{})).status,405);assert.equal((await worker.fetch(req('/api/member?open=1'),bindings,{})).status,404);assert.equal((await worker.fetch(req('/api/today-dashboard'),bindings,{})).status,401);assert.equal((await worker.fetch(req('/internal/private.js'),bindings,{})).status,503);assert.equal((await worker.fetch(req('/.env'),bindings,{})).status,404);assert.equal(assetCalls,before);});
test('missing admission config still rejects before public asset dispatch',async()=>{delete cfg.LOCKED_V2_GATEWAY_SECRET;try{assert.equal((await worker.fetch(req('/assets/app.js'),bindings,{})).status,503);}finally{cfg.LOCKED_V2_GATEWAY_SECRET='synthetic-pages-gateway-test-secret';}});
test('Locked responses always carry security headers and never share account or API state',async()=>{
 const saved=globalThis.caches;
 let calls=0;
 globalThis.caches={default:{match:async()=>{calls++},put:async()=>{calls++}}};
 try{
  for(const path of ['/','/assets/app-test.js','/api/mode','/api/member','/api/source-update','/api/stock?id=2330','/api/today-dashboard','/api/youtube-analysis','/api/search']){
   for(const method of ['GET','POST']){
    const response=await worker.fetch(req(path,method),bindings,{});
    const h=response.headers;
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
    if(method==='POST'||!path.startsWith('/assets/'))assert.equal(h.get('Cache-Control'),'private, no-store');
    if(path==='/api/source-update')assert.equal(response.status,403);
   }
  }
  assert.equal(calls,0);
 }finally{globalThis.caches=saved;}
});


test('Locked mode and readonly routes reject POST before middleware consumes a body',async()=>{
 for(const path of ['/api/mode','/api/today-dashboard','/api/market-heatmap','/api/market-flow']){
  const request=req(path,'POST');
  Object.defineProperty(request,'body',{get(){throw Error('METHOD_ADMISSION_TOUCHED_BODY')}});
  const started=performance.now(),response=await worker.fetch(request,bindings,{});
  assert.equal(response.status,405);
  assert.equal(response.headers.get('Allow'),'GET, HEAD, OPTIONS');
  assert.equal(response.headers.get('Cache-Control'),'private, no-store');
  assert.equal(response.headers.get('X-Edge-Cache'),'BYPASS');
  assert(performance.now()-started<1000);
 }
 const denied=await worker.fetch(req('/api/today-dashboard'),bindings,{});
 assert.equal(denied.status,401);
 assert.equal(denied.headers.get('Cache-Control'),'private, no-store');
});
