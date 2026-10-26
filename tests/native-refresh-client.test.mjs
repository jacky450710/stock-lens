import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';import {readFileSync} from 'node:fs';
const output=await build({entryPoints:['lib/native-market-refresh-client.ts'],bundle:true,format:'esm',platform:'node',write:false});const make=()=>import('data:text/javascript;base64,'+Buffer.from(output.outputFiles[0].text).toString('base64')+'#'+crypto.randomUUID());globalThis.window=new EventTarget();const original=fetch;
test('automatic and force checks coalesce; use only the online read status API, no Writer endpoint',async()=>{const m=await make();let release,calls=0;const wait=new Promise(r=>release=r);globalThis.fetch=async(url,init)=>{calls++;assert.equal(url,'/api/data-status');assert.equal(init.method,undefined);await wait;return Response.json({officialOnline:[{tradeDate:'2026-10-22',networkSucceeded:true}]});};try{const a=m.requestNativeMarketUpdate(),b=m.requestNativeMarketUpdate(true);assert.equal(a,b);release();await a;assert.equal(calls,1);}finally{globalThis.fetch=original;}});
test('force requests official read revalidation, signals changed publication and distinguishes cache from network',async()=>{const m=await make();let calls=0;globalThis.fetch=async url=>{calls++;assert.equal(url,'/api/data-status?refresh=1');return Response.json({officialOnline:[{source:'https://www.twse.com.tw/',tradeDate:'2026-10-22',networkSucceeded:false,mode:'force-rate-limited'}]});};try{const r=await m.requestNativeMarketUpdate(true);assert.equal(calls,1);assert.match(m.nativeUpdateMessage(r),/可信快取/);assert(!m.nativeUpdateMessage(r).includes('線上新取得'));}finally{globalThis.fetch=original;}});
test('network failure is reported without automatic retry or any write fallback',async()=>{const m=await make();let calls=0;globalThis.fetch=async()=>{calls++;throw Error('network')};try{const r=await m.requestNativeMarketUpdate(true);assert.equal(calls,1);assert.equal(r.errorCode,'OFFICIAL_ONLINE_CONNECTION_FAILED');}finally{globalThis.fetch=original;}});
test('shared browser driver contains no server secrets or service credentials',()=>{const code=readFileSync('lib/native-market-refresh-client.ts','utf8');assert(!/MARKET_REMOTE_READER_KEY|SOURCE_UPDATER_SECRET|OAI-Sites-Authorization|\/api\/source-update/.test(code));});
test('only verified revision changes trigger refresh; cache hits, unchanged versions and partial failures do not',async()=>{
 const m=await make(),v={protocol:'sites-native-publication-v1',dataset:'price:TWSE',tradeDate:'2026-10-22',revision:'a'.repeat(64),contentHash:'b'.repeat(64),recordCount:1242,verified:true};
 assert.equal(m.changedNativePublications({officialOnline:[{networkSucceeded:true}]}),false);
 assert.equal(m.changedNativePublications({publishedDatasets:[v]}),true);
 assert.equal(m.changedNativePublications({publishedDatasets:[v]}),false);
 assert.equal(m.changedNativePublications({publishedDatasets:[],publishedErrors:[{dataset:'price:TWSE'}]}),false);
 assert.equal(m.changedNativePublications({publishedDatasets:[{...v,tradeDate:'2026-10-21',revision:'c'.repeat(64)}]}),false);
 assert.equal(m.changedNativePublications({publishedDatasets:[{...v,verified:false,revision:'c'.repeat(64)}]}),false);
 assert.equal(m.changedNativePublications({publishedDatasets:[{...v,tradeDate:'2026-10-23',revision:'c'.repeat(64)}]}),true);
});

test('server-advertised persistence starts an owner preflight then fixed check/continue, and rereads published status once',async()=>{
 const m=await make(),calls=[];let done;const finished=new Promise(r=>done=r);const v={protocol:'source-native-update-v1',continuation:'awaited-http-checkpoint',continuesAfterClose:false};
 globalThis.fetch=async(url,init)=>{calls.push([url,init.method||'GET']);if(url==='/api/data-status'){if(calls.length>1){done();return Response.json({officialOnline:[]});}return Response.json({officialOnline:[],nativePersistence:{protocol:'source-native-update-v1',enabled:true}});}assert.equal(url,'/api/source-update');return Response.json({...v,status:init.method==='POST'?'current':'not-started'});};
 try{await m.requestNativeMarketUpdate();await finished;assert.deepEqual(calls,[['/api/data-status','GET'],['/api/source-update','GET'],['/api/source-update','POST'],['/api/data-status','GET']]);}finally{globalThis.fetch=original;}
});
