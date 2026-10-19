import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {renderToStaticMarkup} from 'react-dom/server';
import {runtime,loadRuntime} from './v2-runtime.mjs';
const db=runtime(),env=globalThis.__v2env;
const mode=await loadRuntime('app/api/mode/route.ts');
const b=await build({entryPoints:['app/page.tsx'],bundle:true,platform:'node',format:'esm',jsx:'automatic',write:false,plugins:[{name:'home-visual-only',setup(p){
 p.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'isolated-home'}));
 p.onResolve({filter:/^@\/components\/stock\/stock-home$/},()=>({path:'stock',namespace:'isolated-home'}));
 p.onResolve({filter:/^@\/components\/member\/member-portal$/},()=>({path:'member',namespace:'isolated-home'}));
 p.onLoad({filter:/.*/,namespace:'isolated-home'},a=>({loader:'tsx',resolveDir:process.cwd(),contents:a.path==='env'?'export const env=globalThis.__v2env':a.path==='stock'?'export function StockHome(){return <main>PROTECTED_ANALYSIS</main>}':'export function LockedGate(){return <main>MEMBER_GATE</main>}'}));
}}]});
const home=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
test('invalid configuration never renders analysis or a login form with side effects',()=>{
 for(const value of [undefined,'','Locked','locked ','unlocked']){env.STOCK_LENS_MODE=value;const html=renderToStaticMarkup(home.default());assert.match(html,/網站模式設定異常/);assert.doesNotMatch(html,/PROTECTED_ANALYSIS|MEMBER_GATE/);}
 env.STOCK_LENS_MODE='locked';assert.match(renderToStaticMarkup(home.default()),/MEMBER_GATE/);
});
test('mode endpoint never labels this build unlocked and anonymous valid mode is unauthorized',async()=>{
 const original=env.DB;env.DB={prepare(){throw Error('UNEXPECTED_DB_ACCESS');}};
 try{for(const value of [undefined,'','unlocked','LOCKED']){env.STOCK_LENS_MODE=value;const r=await mode.GET(new Request('https://locked.example/api/mode'));assert.equal(r.status,503);assert.equal((await r.json()).error,'SITE_MODE_CONFIGURATION_INVALID');}
 env.STOCK_LENS_MODE='locked';const r=await mode.GET(new Request('https://locked.example/api/mode'));assert.equal(r.status,200);assert.equal((await r.json()).mode,'unauthorized');
 }finally{env.DB=original;env.STOCK_LENS_MODE='locked';db.close();}
});
