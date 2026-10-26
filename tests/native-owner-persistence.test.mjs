import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';import {readFileSync} from 'node:fs';
const b=await build({entryPoints:['lib/native-owner-persistence-client.ts'],bundle:true,platform:'node',format:'esm',write:false});const m=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
const view=(status='running',extra={})=>({protocol:'source-native-update-v1',status,continuation:'awaited-http-checkpoint',continuesAfterClose:false,nextStepAfterMs:600,...extra});
function harness(reply){let time=0;const requests=[],waits=[];const drive=m.createNativePersistenceDriver({fetch:async(url,init)=>{assert.equal(url,'/api/source-update');assert.equal(init.credentials,'same-origin');assert.equal(init.cache,'no-store');assert(!init.headers?.Authorization);const action=init.method==='GET'?null:JSON.parse(init.body).action;if(action)assert.deepEqual(Object.keys(JSON.parse(init.body)),['action']);requests.push(action);return reply(action,requests.length,init);},now:()=>time,sleep:async ms=>{waits.push(ms);time+=ms;}});return {drive,requests,waits};}
test('disabled, recovery denied or non-owner preflight never sends POST',async()=>{
 for(const code of ['SOURCE_UPDATER_DISABLED','SOURCE_UPDATER_OWNER_REQUIRED','SOURCE_UPDATER_RECOVERY_REQUIRED']){const h=harness(()=>Response.json({errorCode:code},{status:503}));const r=await h.drive();assert.equal(r.errorCode,code);assert.deepEqual(h.requests,[null]);}
});
test('foreground driver coalesces, preserves CSRF contract and drives shared bounded continuation',async()=>{
 let release;const waiting=new Promise(r=>release=r);const h=harness(async(action,n,init)=>{if(!action){await waiting;return Response.json(view('not-started'));}assert.deepEqual(init.headers,{'Content-Type':'application/json','X-Stock-Lens-Update':'native-v1'});return Response.json(view(n===4?'current':'running'));});
 const a=h.drive(),same=h.drive(true);assert.equal(a,same);release();const r=await a;assert.equal(r.status,'current');assert.deepEqual(h.requests,[null,'check','continue','continue']);assert(h.waits.every(n=>n>=600));
});
test('a reload continues the durable running job; force uses the same controller action',async()=>{
 for(const force of [false,true]){const h=harness(action=>Response.json(view(action?'current':'running')));await h.drive(force);assert.deepEqual(h.requests,[null,force?'force':'continue']);}
});
test('HTML, wrong protocol, request error and 429 stop without retry',async()=>{
 for(const response of [new Response('<html>error</html>',{headers:{'Content-Type':'text/html'}}),Response.json({status:'running'}),Response.json({errorCode:'SOURCE_UPDATER_RATE_LIMITED'},{status:429})]){const h=harness(()=>response);const r=await h.drive();assert.equal(r.status,'paused');assert.equal(h.requests.length,1);}
 const h=harness(()=>{throw Error('network unavailable')});assert.equal((await h.drive()).errorCode,'SOURCE_PERSISTENCE_CONNECTION_FAILED');assert.equal(h.requests.length,1);
});
test('partial publication/failure is terminal and never treated as all datasets current',async()=>{
 const h=harness(action=>Response.json(view(action?'partial':'running',{datasets:[{dataset:'institutional:TWSE',status:'failed'}]})));const r=await h.drive();assert.equal(r.status,'partial');assert.equal(r.datasets[0].status,'failed');assert.equal(h.requests.length,2);
});
test('request count, wall-clock and cancellation impose finite resumable bounds',async()=>{
 const h=harness(()=>Response.json(view()));assert.equal((await h.drive()).errorCode,'SOURCE_PERSISTENCE_STEP_LIMIT');assert.equal(h.requests.length,401);
 const slow=harness(()=>Response.json(view('running',{nextStepAfterMs:5000})));assert.equal((await slow.drive()).errorCode,'SOURCE_PERSISTENCE_WALL_LIMIT');assert(slow.requests.length<401);
 const controller=new AbortController(),cancel=harness(()=>{controller.abort();return Response.json(view());});const r=await cancel.drive(false,controller.signal);assert.equal(r.errorCode,'SOURCE_PERSISTENCE_CANCELLED');assert.deepEqual(cancel.requests,[null]);
});
test('browser coordinator cancels on pagehide and always removes its listener',async()=>{
 const savedWindow=globalThis.window,oldFetch=fetch,target=new EventTarget();globalThis.window=target;let calls=0;
 globalThis.fetch=async()=>{calls++;target.dispatchEvent(new Event('pagehide'));return Response.json(view());};
 try{assert.equal((await m.requestOwnerPersistence()).errorCode,'SOURCE_PERSISTENCE_CANCELLED');assert.equal(calls,1);}finally{globalThis.window=savedWindow;globalThis.fetch=oldFetch;}
});
test('driver carries no server Secret, service bearer, HMAC or client-selected dataset/date',()=>{const code=readFileSync('lib/native-owner-persistence-client.ts','utf8');assert(!/SOURCE_UPDATER_SECRET|MARKET_READER_V2_SECRET|OAI-Sites-Authorization|X-Market-Reader-Signature/.test(code));assert(!/JSON.stringify\(\{(?:dataset|date)/.test(code));});

test('read-only owner monitoring is not permission to write while disabled or recovery is missing',async()=>{
 for(const extra of [{writerEnabled:false},{writerEnabled:true,recoveryStatus:'MISSING'}]){const h=harness(()=>Response.json(view('not-started',extra)));const r=await h.drive();assert.equal(r.status,'paused');assert.equal(h.requests.length,1);}
});
test('waiting official release or bounded history stops this foreground window without a timer retry',async()=>{
 for(const state of ['waiting','bounded']){const h=harness(action=>Response.json(view(action?state:'running')));const result=await h.drive();assert.equal(result.status,state);assert.equal(h.requests.length,2);assert.equal(h.waits.length,0);}
});
