import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';import {readFileSync} from 'node:fs';
const output=await build({entryPoints:['lib/native-market-refresh-client.ts'],bundle:true,format:'esm',platform:'node',write:false});
const make=()=>import('data:text/javascript;base64,'+Buffer.from(output.outputFiles[0].text).toString('base64')+'#'+crypto.randomUUID());
globalThis.window=new EventTarget();globalThis.document={hidden:false};
const original=fetch;
test('one tab coalesces auto/manual checks; a server failure is not retried or presented as a completed update',async()=>{
 const m=await make();let release,calls=0;const wait=new Promise(r=>release=r);globalThis.fetch=async(url,init)=>{calls++;assert.equal(url,'/api/source-update');assert.equal(init.body,'{"action":"check"}');assert(!JSON.stringify(init).includes('Secret'));await wait;return Response.json({errorCode:'SOURCE_UPDATER_RECOVERY_REQUIRED'},{status:503});};
 try{const first=m.requestNativeMarketUpdate(),second=m.requestNativeMarketUpdate(true);assert.equal(first,second);release();const r=await first;assert.equal(calls,1);assert.match(m.nativeUpdateMessage(r),/等待資料復原驗證/);}finally{globalThis.fetch=original;}
});
test('new publication triggers shared re-read only after an acknowledged server result; missing data is never a new publication',async()=>{
 const m=await make();let calls=0,published=0;const listener=()=>published++;window.addEventListener(m.NATIVE_PUBLICATION_CHANGED,listener);globalThis.fetch=async()=>Response.json(++calls===1?{status:'running',datasets:[{dataset:'price:TWSE',publishedDate:'2026-10-21'}]}:{status:'partial',datasets:[{dataset:'price:TWSE',publishedDate:'2026-10-22'},{dataset:'price:TPEx',publishedDate:null}]});
 try{const r=await m.requestNativeMarketUpdate(true);assert.equal(calls,2);assert.equal(published,1);assert.equal(r.status,'partial');assert.match(m.nativeUpdateMessage(r),/部分來源未完成/);}finally{globalThis.fetch=original;window.removeEventListener(m.NATIVE_PUBLICATION_CHANGED,listener);}
});
test('hidden tab pauses without fetch; the driver promises no unreliable detached background job',async()=>{
 const m=await make();document.hidden=true;let calls=0;globalThis.fetch=async()=>{calls++;throw Error('unexpected')};try{await m.requestNativeMarketUpdate(true);assert.equal(calls,0);}finally{document.hidden=false;globalThis.fetch=original;}
});
test('shared client does not carry credentials; only Source UI may start an update',()=>{
 const source=readFileSync('lib/native-market-refresh-client.ts','utf8');assert(!/MARKET_REMOTE_READER_KEY|SOURCE_UPDATER_SECRET|OAI-Sites-Authorization/.test(source));
 for(const file of ['components/stock/stock-home.tsx','components/stock/market-hub.tsx'])assert(readFileSync(file,'utf8').includes('if(!memberNavigation)'));
});
