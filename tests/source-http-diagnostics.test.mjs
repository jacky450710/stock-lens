import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadRuntime} from './v2-runtime.mjs';
const {createHttpDiagnostics,HTTP_DIAGNOSTIC_PATH}=await loadRuntime('lib/source-http-diagnostics.ts');
const id='appgprj_6ac7d3e5dd448191a733e606cae4b7b2',origin='https://example.chatgpt.site';
const config=()=>({STOCK_LENS_MODE:'unlocked',DATA_JOB_OWNER_PRIVATE:'1',SOURCE_HTTP_DIAGNOSTICS_ENABLED:'1',SOURCE_HTTP_DIAGNOSTICS_UNTIL:new Date(Date.now()+300000).toISOString(),SOURCE_UPDATER_OWNER_USER_ID:'synthetic-owner',SOURCE_HTTP_MIS_PROBE_APPROVED:'1'});
const request=(target='mis-fixed-sample',extra={},body=JSON.stringify({target}))=>new Request(origin+HTTP_DIAGNOSTIC_PATH,{method:'POST',headers:{'oai-authenticated-user-id':'synthetic-owner',Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json','X-Stock-Lens-Diagnostic':'readonly-v1',...extra},body});
const silent=()=>{};
test('disabled, expired, oversized window and missing owner configuration never fetch',async()=>{
 for(const override of [{SOURCE_HTTP_DIAGNOSTICS_ENABLED:'0'},{SOURCE_HTTP_DIAGNOSTICS_UNTIL:new Date(Date.now()-1).toISOString()},{SOURCE_HTTP_DIAGNOSTICS_UNTIL:new Date(Date.now()+3600000).toISOString()},{SOURCE_UPDATER_OWNER_USER_ID:''}]){let calls=0;const r=await createHttpDiagnostics()(request(),{...config(),...override},id,async()=>{calls++;throw Error()},silent);assert([403,503].includes(r.status));assert.equal(calls,0);}
});
test('anonymous, other user, transport credential and Reader signature cannot authorize diagnostics',async()=>{
 for(const h of [{'oai-authenticated-user-id':''},{'oai-authenticated-user-id':'other'},{'OAI-Sites-Authorization':'Bearer synthetic-secret'},{'X-Market-Reader-Signature':'synthetic-signature'}]){const logs=[];const r=await createHttpDiagnostics()(request(undefined,h),config(),id,()=>assert.fail('unauthorized fetch'),e=>logs.push(e));assert.equal(r.status,403);assert(!JSON.stringify(logs).includes('synthetic-secret'));assert(!JSON.stringify(logs).includes('synthetic-signature'));}
});
test('CSRF, arbitrary URL, extra fields, invalid JSON and oversized body are rejected',async()=>{
 const cases=[request(undefined,{Origin:'https://evil.test'}),request(undefined,{'Sec-Fetch-Site':'cross-site'}),request(undefined,{},'{"target":"mis-fixed-sample","url":"https://evil.test"}'),request('https://evil.test'),request(undefined,{},'['),request(undefined,{},' '.repeat(97))];
 for(const req of cases){const r=await createHttpDiagnostics()(req,config(),id,()=>assert.fail('invalid request fetch'),silent);assert([400,403].includes(r.status));}
});
test('owner GET is a nonce-CSP protected manual page, with zero upstream calls',async()=>{
 const r=await createHttpDiagnostics()(new Request(origin+HTTP_DIAGNOSTIC_PATH,{headers:{'oai-authenticated-user-id':'synthetic-owner'}}),config(),id,()=>assert.fail('GET fetch'),silent);assert.equal(r.status,200);assert.match(r.headers.get('content-security-policy'),/frame-ancestors 'none'/);assert.match(await r.text(),/textContent/);
});
test('fixed MIS batch uses one manual GET, no forwarded credentials, sanitized field evidence and no DB',async()=>{
 let calls=0;const logs=[];const vars=new Proxy(config(),{get(o,k){assert.notEqual(k,'DB');return o[k]}});
 const result=await createHttpDiagnostics()(request(),vars,id,async(url,options)=>{calls++;assert.match(url,/ex_ch=tse_2330\.tw%7Cotc_6173/);assert.equal(options.redirect,'manual');assert.equal(options.headers.Authorization,undefined);assert.equal(options.headers.Cookie,undefined);return new Response(JSON.stringify({rtcode:'0000',secret:'DO_NOT_ECHO',msgArray:[{c:'6173',ex:'otc',d:'20261022',t:'13:30:00',z:'293.50',y:'284.50',Cookie:'DO_NOT_ECHO'}]}),{headers:{'Content-Type':'application/json'}})},e=>logs.push(e));
 const r=await result.json();assert.equal(calls,1);assert.equal(r.httpStatus,200);assert.deepEqual(r.observedDates,['20261022']);assert.equal(r.sample[0].y,'284.50');assert.equal(r.recordCount,1);assert.equal(r.persisted,false);assert.equal(r.bodyComplete,true);assert.match(r.bodySha256,/^[a-f0-9]{64}$/);assert(!JSON.stringify([r,logs]).includes('DO_NOT_ECHO'));assert.match(r.validation,/NOT_PROVIDER_VALIDATED/);
});
test('302 location is hashed, never followed, and private query values never returned',async()=>{
 const r=await createHttpDiagnostics()(request('tpex-csv-11370'),config(),id,async()=>new Response(null,{status:302,headers:{Location:'https://www.tpex.org.tw/errors?token=DO_NOT_ECHO'}}),silent);const data=await r.json();assert.equal(data.httpStatus,302);assert.equal(data.redirect.knownPath,'/errors');assert.equal(data.redirect.followed,false);assert.equal(data.bodyComplete,false);assert(!JSON.stringify(data).includes('DO_NOT_ECHO'));
});
test('announced and streamed byte limits stop without reporting a complete payload',async()=>{
 for(const response of [()=>new Response('small',{headers:{'Content-Length':'9999999'}}),()=>new Response('x'.repeat(131073))]){const r=await createHttpDiagnostics()(request(),config(),id,response,silent);const data=await r.json();assert.equal(data.errorCode,'HTTP_DIAGNOSTICS_BYTE_LIMIT');assert.equal(data.bodyComplete,false);assert.equal(data.bodySha256,null);}
});
test('one target only once per isolate window; global rate enforcement is not claimed',async()=>{
 const handler=createHttpDiagnostics();const upstream=async()=>new Response('[]',{headers:{'Content-Type':'application/json'}});const first=await handler(request(),config(),id,upstream,silent);assert.equal((await first.json()).limiterScope,'isolate');assert.equal((await handler(request(),config(),id,()=>assert.fail('repeat fetch'),silent)).status,429);
});
test('network exception content is not echoed; HTML and CSV are not claimed as market success',async()=>{
 const failure=await createHttpDiagnostics()(request(),config(),id,async()=>{throw Error('token=DO_NOT_ECHO')},silent);assert(!JSON.stringify(await failure.json()).includes('DO_NOT_ECHO'));
 for(const [body,type,validation] of [['<html>error</html>','text/html','NOT_MARKET_DATA'],['code,name\n6173,test','text/csv','BODY_RECEIVED_NOT_CSV_VALIDATED']]){const r=await createHttpDiagnostics()(request('tpex-csv-11371'),config(),id,async()=>new Response(body,{headers:{'Content-Type':type}}),silent);const data=await r.json();assert.equal(data.validation,validation);assert.equal(data.recordCount,null);}
});
test('stalled body times out with bounded completion, no retry and no partial hash',async()=>{
 const r=await createHttpDiagnostics()(request(),config(),id,async()=>new Response(new ReadableStream({start(){},cancel(){}})),silent);const data=await r.json();assert.equal(data.errorCode,'HTTP_DIAGNOSTICS_TIMEOUT');assert.equal(data.bodyComplete,false);assert.equal(data.autoRetry,false);assert(data.durationMs<6500);
});
test('stalled response headers also hit the same deadline and concurrent probes are rejected',async()=>{
 const handler=createHttpDiagnostics();let started;const ready=new Promise(resolve=>{started=resolve});const first=handler(request(),config(),id,async()=>{started();return new Promise(()=>{})},silent);await ready;const second=await handler(request('twse-price'),config(),id,()=>assert.fail('concurrent fetch'),silent);assert.equal(second.status,429);const data=await (await first).json();assert.equal(data.errorCode,'HTTP_DIAGNOSTICS_TIMEOUT');assert(data.durationMs<6500);
});
test('Worker route is Source-only and diagnostic module imports no writer/member/storage dependencies',()=>{
 const source=readFileSync('lib/source-http-diagnostics.ts','utf8'),worker=readFileSync('worker/index.ts','utf8');assert(!/^import /m.test(source));assert(!source.includes('.prepare('));assert(!source.includes('waitUntil'));assert(worker.includes('if(url.pathname===HTTP_DIAGNOSTIC_PATH)return sourceHttpDiagnostics(request,diagnosticVars,hosting.project_id)'));
});

const {sourceIdentityBootstrap}=await loadRuntime('lib/source-http-diagnostics.ts');
test('identity bootstrap rejects service tokens, other platform emails, absent user and expired policy attestation',async()=>{const email='owner@example.test';const hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(email))).toString('hex');const vars={...config(),SOURCE_HTTP_BOOTSTRAP_UNTIL:new Date(Date.now()+600000).toISOString(),SOURCE_HTTP_BOOTSTRAP_OWNER_EMAIL_SHA256:hash};for(const extra of [{'oai-authenticated-user-email':'other@example.test'},{'oai-authenticated-user-id':''},{Authorization:'Bearer test'}]){const req=new Request(origin+HTTP_DIAGNOSTIC_PATH+'/bootstrap',{headers:{'oai-authenticated-user-id':'site-scoped-owner','oai-authenticated-user-email':email,...extra}});assert.equal((await sourceIdentityBootstrap(req,vars,id)).status,403)}const req=new Request(origin+HTTP_DIAGNOSTIC_PATH+'/bootstrap',{headers:{'oai-authenticated-user-id':'site-scoped-owner','oai-authenticated-user-email':email}});const response=await sourceIdentityBootstrap(req,vars,id);assert.equal(response.status,200);const text=await response.text();assert(!text.includes(email));assert(!text.includes('site-scoped-owner'));assert.equal((await sourceIdentityBootstrap(req,{...vars,SOURCE_HTTP_BOOTSTRAP_UNTIL:'2000-01-01'},id)).status,503)});
test('MIS terms unconfirmed prevents even an authenticated owner probe',async()=>{const response=await createHttpDiagnostics()(request(),{...config(),SOURCE_HTTP_MIS_PROBE_APPROVED:'0'},id,()=>assert.fail('MIS not approved'),silent);assert.equal((await response.json()).errorCode,'HTTP_DIAGNOSTICS_MIS_TERMS_UNCONFIRMED')});

test('bootstrap disabled reasons distinguish missing runtime binding, expired and oversized windows',async()=>{for(const [value,reason]of [[undefined,'DEADLINE_MISSING_OR_INVALID'],['2000-01-01','DEADLINE_EXPIRED'],[new Date(Date.now()+3600000).toISOString(),'DEADLINE_TOO_FAR']]){const r=await sourceIdentityBootstrap(new Request(origin+HTTP_DIAGNOSTIC_PATH+'/bootstrap'),{...config(),SOURCE_HTTP_BOOTSTRAP_UNTIL:value},id);const data=await r.json();assert.equal(data.reason,reason);assert.equal(data.sourceCalled,false)}});
