import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {build} from 'esbuild';
import {PGlite} from '@electric-sql/pglite';
import {loadRuntime} from './v2-runtime.mjs';
const BASE=readFileSync('tests/fixtures/locked-v2-postgres-baseline.sql','utf8');
const MIGRATION=readFileSync('supabase/migrations/20261020001521_locked_v2_gateway_service.sql','utf8');
const SITE='appgprj_6ad569d4c89c8191a573bd4568f3bcda',ORIGIN='https://isolated.example';
const SECRET='synthetic-only-test-key-not-a-runtime-secret';
const built=await build({entryPoints:['supabase/functions/locked-v2-member-gateway/handler.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {createGateway}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
async function setup(){const pg=new PGlite();await pg.exec(BASE);await pg.exec(MIGRATION);await pg.query("select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false)");const rpc=async(op,p)=>{try{return (await pg.query('select public.locked_v2_gateway($1,$2,$3) as data',[SITE,op,p])).rows[0].data}catch(e){throw Object.assign(Error('RPC_FAILURE'),{safeCode:e.message.includes('duplicate key')?'EMAIL_REGISTERED':e.message})}};const cfg={secret:SECRET};return {pg,rpc,cfg,handle:createGateway(()=>cfg,rpc)}}
async function signed(op,p,overrides={}){const time=String(Date.now()),nonce=crypto.randomUUID(),body=JSON.stringify({operation:op,payload:p}),key=await crypto.subtle.importKey('raw',new TextEncoder().encode(SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);const sig=Buffer.from(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(`${SITE}\n${time}\n${nonce}\n${body}`))).toString('hex');return new Request('https://gateway.example',{method:'POST',body,headers:{'x-stock-lens-site':SITE,'x-stock-lens-time':time,'x-stock-lens-nonce':nonce,'x-stock-lens-signature':sig,...overrides}});}
const sha=async s=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))).toString('hex');
async function send(s,op,p){const r=await s.handle(await signed(op,p));return {r,body:await r.json()};}
async function signup(s,email='synthetic@example.invalid'){const a=await send(s,'register',{email,password:'Synthetic-password-2026'});assert.equal(a.r.status,200,JSON.stringify(a.body));return {...a.body.data,tokenHash:await sha(a.body.data.token)};}
test('real PostgreSQL + Gateway: registration/session/login/logout, history and five atomic credits',async()=>{const s=await setup();try{
 const a=await signup(s);assert.equal(a.member.remaining,5);assert.equal(a.member.role,'member');assert(!JSON.stringify(a).includes('passwordHash'));
 const args={tokenHash:a.tokenHash,stockId:'2330',tradeDate:'2026-10-19'};const first=await send(s,'finish_analysis',args);assert.equal(first.body.data.remaining,4);
 const repeat=await send(s,'finish_analysis',args);assert.equal(repeat.body.data.remaining,4);
 const many=await Promise.all(['2454','2317','2327','6488','3017','3324'].map(stockId=>send(s,'finish_analysis',{...args,stockId})));assert.equal(many.filter(x=>x.r.status===200).length,4);assert.equal(many.filter(x=>x.r.status===402).length,2);
 assert.equal((await s.pg.query('select count(*)::integer as n from locked_v2.member_analyses where charged=1')).rows[0].n,5);
 assert.equal((await send(s,'finish_analysis',args)).r.status,200);
 assert.equal((await send(s,'login',{email:a.member.email,password:'wrong-password-xx'})).r.status,401);
 const b=await send(s,'login',{email:a.member.email,password:'Synthetic-password-2026'});assert.equal(b.r.status,200);assert.equal(b.body.data.member.remaining,0);
 assert.equal((await send(s,'logout',{tokenHash:a.tokenHash})).r.status,200);
 assert.equal((await send(s,'read_session',{tokenHash:a.tokenHash})).r.status,401);
 const hash=await sha(b.body.data.token);await s.pg.query('update locked_v2.email_sessions set expires_at=1 where token_hash=$1',[hash]);assert.equal((await send(s,'read_session',{tokenHash:hash})).r.status,401);
 }finally{await s.pg.close()}});
test('HMAC, Audience, timestamp, nonce replay, fake session and member Admin denial',async()=>{const s=await setup();try{
 const a=await signup(s);const p={tokenHash:a.tokenHash};
 assert.equal((await send(s,'admin_list',p)).r.status,403);
 const request=await signed('read_session',p);assert.equal((await s.handle(request.clone())).status,200);assert.equal((await s.handle(request)).status,409);
 for(const headers of [{'x-stock-lens-site':'wrong-site'},{'x-stock-lens-signature':'0'.repeat(64)},{'x-stock-lens-time':'1000000000000'}])assert.equal((await s.handle(await signed('read_session',p,headers))).status,401);
 assert.equal((await send(s,'read_session',{tokenHash:'0'.repeat(64),memberId:a.member.id,role:'admin'})).r.status,401);
 const before=(await s.pg.query('select count(*) as n from locked_v2.analysis_history')).rows[0].n;
 await send(s,'finish_analysis',{tokenHash:'0'.repeat(64),stockId:'2330',tradeDate:'2026-10-19'});assert.equal((await s.pg.query('select count(*) as n from locked_v2.analysis_history')).rows[0].n,before);
 for(let i=0;i<11;i++){const b=await send(s,'login',{email:'no-user@example.invalid',password:'no-password-xx'});assert.equal(b.r.status,i<10?401:429);}
 const admin=await signup(s,'admin-synthetic@example.invalid');s.cfg.adminUuid=admin.member.id;
 assert.equal((await send(s,'read_session',{tokenHash:admin.tokenHash})).body.data.role,'admin');
 const action={tokenHash:admin.tokenHash,memberId:a.member.id,action:'add_quota',delta:2,note:'synthetic test',operationId:crypto.randomUUID()};
 assert.equal((await send(s,'admin_action',action)).body.data.member.remaining,7);assert.equal((await send(s,'admin_action',action)).body.data.member.remaining,7);
 assert.equal((await send(s,'admin_list',{tokenHash:admin.tokenHash})).r.status,200);
 await s.pg.query("select set_config('request.jwt.claims','{\"role\":\"anon\"}',false)");await assert.rejects(()=>s.rpc('session',p),/RPC_FAILURE/);
 }finally{await s.pg.close()}});
test('Site actual /api/member + guards use PostgreSQL only; secure cookie, Origin, config fail-closed',async()=>{const s=await setup();const old=globalThis.fetch;try{
 globalThis.__v2env={STOCK_LENS_MODE:'locked',LOCKED_V2_MEMBER_BACKEND:'supabase',LOCKED_V2_SITE_ID:SITE,LOCKED_V2_GATEWAY_SECRET:SECRET,LOCKED_V2_MEMBER_GATEWAY_URL:'https://hjlsuzqnomxfqpskposg.supabase.co/functions/v1/locked-v2-member-gateway',LOCKED_V2_MARKET_READS_ENABLED:'0'};
 let calls=0;globalThis.fetch=async(url,init)=>{assert.equal(new URL(url).hostname,'hjlsuzqnomxfqpskposg.supabase.co');calls++;return s.handle(new Request(url,init))};
 const route=await loadRuntime('app/api/member/route.ts',true),guard=await loadRuntime('lib/locked-request-access.ts',true);
 const request=(action,origin=ORIGIN)=>new Request(ORIGIN+'/api/member',{method:'POST',headers:{Origin:origin},body:JSON.stringify({action,email:'site-synthetic@example.invalid',password:'Synthetic-password-2026',passwordConfirm:'Synthetic-password-2026'})});
 assert.equal((await route.POST(request('signup','https://evil.example'))).status,403);assert.equal(calls,0);
 const r=await route.POST(request('signup'));assert.equal(r.status,200);const cookie=r.headers.get('set-cookie');assert.match(cookie,/HttpOnly; Secure; SameSite=Strict/);
 const tokenCookie=cookie.split(';')[0];const state=await route.GET(new Request(ORIGIN+'/api/member',{headers:{cookie:tokenCookie}}));assert.equal(state.status,200);assert.equal((await state.json()).member.remaining,5);
 const anon=await guard.checkLockedRequest(new Request(ORIGIN+'/api/stock?id=2330'));assert.equal(anon.status,401);
 const data=await guard.checkLockedRequest(new Request(ORIGIN+'/api/stock?id=2330',{headers:{cookie:tokenCookie}}));assert.equal(data.status,503);
 const admin=await guard.checkLockedRequest(new Request(ORIGIN+'/api/admin/members',{headers:{cookie:tokenCookie,'x-admin-role':'admin'}}));assert.equal(admin.status,403);
 delete globalThis.__v2env.STOCK_LENS_MODE;const before=calls;assert.equal((await route.POST(request('login'))).status,503);assert.equal(calls,before);
 }finally{globalThis.fetch=old;await s.pg.close()}});

test('market BFF never touches local D1; Source errors/invalid data do not charge, valid retries deduplicate',async()=>{const s=await setup(),old=fetch;try{
 const a=await signup(s,'reader-synthetic@example.invalid');
 const p=await loadRuntime('lib/market-reader-protocol.ts',true),readSecret='synthetic-independent-reader-secret-32-characters';
 globalThis.__v2env={STOCK_LENS_MODE:'locked',LOCKED_V2_MEMBER_BACKEND:'supabase',LOCKED_V2_SITE_ID:SITE,LOCKED_V2_GATEWAY_SECRET:SECRET,LOCKED_V2_MEMBER_GATEWAY_URL:'https://hjlsuzqnomxfqpskposg.supabase.co/functions/v1/locked-v2-member-gateway',LOCKED_V2_MARKET_READS_ENABLED:'1',LOCKED_V2_MARKET_READER_URL:p.MARKET_READER_ORIGIN+p.MARKET_READER_PATH,LOCKED_V2_READER_SECRET:readSecret,LOCKED_V2_READER_DISPATCH_TOKEN:'synthetic-transport'};
 Object.defineProperty(globalThis.__v2env,'DB',{get(){throw Error('UNEXPECTED_LOCAL_D1_ACCESS')}});
 const bars=[];for(let i=0;i<60;i++){const d=new Date(Date.UTC(2026,6,1+i));bars.push({date:d.toISOString().slice(0,10),open:100,high:102,low:99,close:101,volume:1000});}
 let sourceMode='unavailable',sourceCalls=0;
 globalThis.fetch=async(url,init)=>{if(new URL(url).hostname==='hjlsuzqnomxfqpskposg.supabase.co')return s.handle(new Request(url,init));sourceCalls++;assert.equal(new URL(url).origin,p.MARKET_READER_ORIGIN);if(sourceMode==='unavailable')return new Response('{}',{status:503});const u=new URL(url),symbol=u.searchParams.get('symbol'),resource=u.searchParams.get('resource'),currentBars=sourceMode==='bar-conflict'?bars.map((b,i)=>i===bars.length-1?{...b,date:'2026-10-20'}:b):bars,date=resource==='quote'?'2026-10-19':currentBars.at(-1).date,data=resource==='quote'?{id:symbol,market:'上市',price:101,tradeDate:date}:{id:symbol,market:'上市',bars:currentBars,analysis:sourceMode==='incomplete'?null:{synthetic:true},...(sourceMode==='retained'?{analysisChargeable:false,analysisStatus:'partial',historyReadError:'HISTORY_BEHIND_QUOTE'}:{})},text=JSON.stringify({protocol:p.MARKET_READER_VERSION,sourceSiteId:p.MARKET_READER_SOURCE_ID,clientSiteId:SITE,resource,symbol,effectiveDate:date,entitlementDate:currentBars.at(-1).date,data:resource==='stock'&&['valid','invalid-remote','bar-conflict'].includes(sourceMode)?{...data,latestOfficialQuote:{id:sourceMode==='invalid-remote'?'bad':symbol,market:'上市',price:sourceMode==='bar-conflict'?102:101,open:100,high:102,low:99,volume:1000,previous:null,tradeDate:'2026-10-20',time:'2026-10-20T14:30:00+08:00',canonical:true,quoteType:'official-daily'},latestPriceDate:'2026-10-20',technicalDataDate:currentBars.at(-1).date,remoteMarket:{verified:true,date:'2026-10-20',protocol:'stock-lens-market-reader-v1',completeness:'partial',rootHash:'a'.repeat(64)}}:data});return new Response(text,{headers:{'X-Market-Reader-Signature':await p.readerMac(readSecret,init.headers['X-Market-Reader-Nonce']+'\n'+text)}});};
 const req=id=>new Request(ORIGIN+'/api/stock?id='+id,{method:'POST',headers:{origin:ORIGIN,cookie:'stock_lens_session='+a.token}});
 const request=req;
 const guard=await loadRuntime('lib/locked-request-access.ts',true),route=guard.withLockedApi(()=>{throw Error('ORIGINAL_D1_HANDLER_MUST_NOT_RUN')});
 const first=await route(request('2330'));assert.equal(first.status,503,await first.text());assert.equal(sourceCalls,1);
 sourceMode='incomplete';const incomplete=await route(request('2454'));assert.equal(incomplete.status,503,await incomplete.text());
 assert.equal((await s.pg.query('select count(*)::integer as n from locked_v2.member_analyses')).rows[0].n,0);
 sourceMode='invalid-remote';const invalidRemote=await route(request('2327'));assert.equal(invalidRemote.status,503);assert.equal((await invalidRemote.json()).errorCode,'MARKET_READER_REMOTE_QUOTE_INVALID');assert.equal((await s.pg.query('select count(*)::integer as n from locked_v2.member_analyses')).rows[0].n,0);
 sourceMode='bar-conflict';const conflict=await route(request('3017'));assert.equal(conflict.status,503);assert.equal((await conflict.json()).errorCode,'MARKET_READER_REMOTE_QUOTE_INVALID');assert.equal((await s.pg.query('select count(*)::integer as n from locked_v2.member_analyses')).rows[0].n,0);
 sourceMode='retained';const retained=await route(request('1802'));assert.equal(retained.status,200);assert.equal((await retained.json()).analysisCreditCharged,false);assert.equal((await s.pg.query('select count(*)::integer as n from locked_v2.member_analyses')).rows[0].n,0);assert.equal((await send(s,'read_session',{tokenHash:a.tokenHash})).body.data.remaining,5);
 sourceMode='valid';for(let i=0;i<2;i++){const result=await route(request('2317'));assert.equal(result.status,200,await result.text());}
 assert.equal((await s.pg.query('select count(*)::integer as n from locked_v2.member_analyses where charged=1')).rows[0].n,1);
 assert.equal((await send(s,'read_session',{tokenHash:a.tokenHash})).body.data.remaining,4);
 await s.pg.query('update locked_v2.members set credits=1 where id=$1',[a.member.id]);
 const authorizedQuote=await route(new Request(ORIGIN+'/api/quote?id=2317',{headers:{cookie:'stock_lens_session='+a.token}}));assert.equal(authorizedQuote.status,200,await authorizedQuote.text());
 assert.equal((await send(s,'read_session',{tokenHash:a.tokenHash})).body.data.remaining,0);

 const before=sourceCalls;assert.equal((await route(new Request(ORIGIN+'/api/stock?id=2330',{method:'POST',headers:{origin:ORIGIN}}))).status,401);assert.equal(sourceCalls,before);
 // A warmed Source cache is public market evidence, never a session credential.
 const chargedBefore=(await s.pg.query('select count(*)::integer as n from locked_v2.member_analyses where charged=1')).rows[0].n;
 assert.equal((await send(s,'logout',{tokenHash:a.tokenHash})).r.status,200);
 const revoked=await route(request('2317'));assert.equal(revoked.status,401);assert.equal(sourceCalls,before);
 assert.equal((await s.pg.query('select count(*)::integer as n from locked_v2.member_analyses where charged=1')).rows[0].n,chargedBefore);
 }finally{globalThis.fetch=old;await s.pg.close()}});
