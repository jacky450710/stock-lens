import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {runtime,loadRuntime} from './v2-runtime.mjs';
import {loadTS} from './load-ts.mjs';
const BASE='f08ae8e5b8dd3a037c5af593d83aa12575386b9c';
const CLIENT='appgprj_6ad569d4c89c8191a573bd4568f3bcda';
const sourceUrl='https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site';
const db=runtime(),env=globalThis.__v2env;
const auth=await loadRuntime('app/api/member/route.ts'),members=await loadRuntime('lib/membership.ts'),stock=await loadRuntime('app/api/stock/route.ts'),intraday=await loadRuntime('app/api/intraday/route.ts'),admin=await loadRuntime('app/api/admin/members/route.ts');
const analysis=await loadTS('lib/analysis.ts'),cdp=await loadTS('lib/cdp-resonance.ts');
const {DAILY_VERSION}=await loadTS('lib/canonical-daily.ts');
const fixture=JSON.parse(readFileSync('preview/fixture.json')).data;
const request=(path,body,cookie='')=>new Request('https://v2.synthetic.invalid'+path,{method:body?'POST':'GET',headers:{origin:'https://v2.synthetic.invalid',cookie,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
const writes=()=>Number(db.prepare('SELECT total_changes() n').get().n);
let cookie='',account,calls=0;
globalThis.fetch=async()=>{calls++;throw Error('NO_PRODUCTION_NETWORK_IN_TEST');};
const seed=symbol=>{const data={...structuredClone(fixture),id:symbol,dailyVersion:DAILY_VERSION,priceDataDate:fixture.bars.at(-1).date};data.bars=data.bars.map(b=>({...b,symbol}));data.analysis=analysis.analyze(data.bars,symbol);db.prepare('INSERT INTO data_snapshots(key,payload,data_date,updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload').run('stock:'+symbol,JSON.stringify(data),data.priceDataDate,Date.now());return data;};

test('reuse exact membership/schema and v23 analysis/UI; candidate has no Probe-only restrictions',()=>{
 for(const file of ['lib/membership.ts','db/schema.ts',...readdirSync('drizzle-v2').filter(x=>x.endsWith('.sql')).map(x=>'drizzle-v2/'+x)])assert.equal(readFileSync(file,'utf8'),execFileSync('git',['show',BASE+':'+file],{encoding:'utf8'}),file);
 const evidence=JSON.parse(readFileSync('tests/locked-existing-integration-evidence.json'));
 for(const group of ['alreadyIdenticalAnalysis','portedExactV23'])for(const [file,hash] of Object.entries(evidence[group]))assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),hash,file);
 const hosting=JSON.parse(readFileSync('.openai/hosting.json'));assert.equal(hosting.project_id,CLIENT);assert.equal(hosting.d1,'DB');
 assert(!existsSync('probe/application.tsx'));assert(!readFileSync('lib/locked-request-access.ts','utf8').includes('v2CapabilityDenied'));
});
test('registration and member session use the original single SQLite ledger, five credits and ordinary-role Admin denial',async()=>{
 const r=await auth.POST(request('/api/member',{action:'signup',email:'candidate@synthetic.invalid',password:'synthetic member password',passwordConfirm:'synthetic member password'}));assert.equal(r.status,200);account=(await r.json()).member;cookie=r.headers.get('Set-Cookie').split(';')[0];assert.equal(account.remaining,5);
 assert.match(r.headers.get('Set-Cookie'),/HttpOnly; Secure; SameSite=Strict/);
 assert.equal((await auth.GET(request('/api/member',null,cookie))).status,200);
 assert.equal((await admin.GET(request('/api/admin/members',null,cookie))).status,403);assert.equal(calls,0);
});
test('authenticated catalogue search remains available; anonymous search cannot trigger any provider',async()=>{
 const search=await loadRuntime('app/api/search/route.ts'),oldFetch=globalThis.fetch;let catalogueRequests=0;
 globalThis.fetch=async()=>{catalogueRequests++;return Response.json([]);};
 try{
  assert.equal((await search.GET(request('/api/search'))).status,401);assert.equal(catalogueRequests,0);
  const response=await search.GET(request('/api/search',null,cookie));assert.equal(response.status,200);
  const value=await response.json();assert(value.stocks.some(s=>s.id==='2330'));assert(catalogueRequests>0);
  assert.equal((await members.readMember(account.id)).remaining,5);
 }finally{globalThis.fetch=oldFetch;}
});
test('actual stock POST computes full existing analysis and charges once for repeated stock/date',async()=>{
 seed('2330');const response=await stock.POST(request('/api/stock?id=2330',{},cookie));const data=await response.json();assert.equal(response.status,200,JSON.stringify(data));assert(data.analysis);assert(data.bars.length>=60);assert.equal((await members.readMember(account.id)).remaining,4);
 // Only remove the original 500ms throttle timestamp in this synthetic database.
 db.prepare('UPDATE members SET last_request_at=0 WHERE id=?').run(account.id);
 assert.equal((await stock.POST(request('/api/stock?id=2330',{},cookie))).status,200);
 assert.equal((await members.readMember(account.id)).remaining,4);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM member_analyses WHERE member_id=? AND charged=1').get(account.id).n,1);assert.equal(calls,0);
});
test('60-minute actual handler uses one synthetic protected Reader response and cache; MA60 remains computable',async()=>{
 const {normalizeFugle60m}=await loadTS('lib/fugle-60m.ts');const rows=[];
 for(let ago=26;ago>=1;ago--){const d=new Date(Date.now()-ago*86400000),day=new Date(d.getTime()+8*3600000).toISOString().slice(0,10);if([0,6].includes(new Date(day).getUTCDay()))continue;for(let hour=9;hour<=13;hour++)rows.push({date:`${day}T${String(hour).padStart(2,'0')}:00:00+08:00`,open:100,high:101,low:99,close:100,volume:10});}
 const value=normalizeFugle60m({symbol:'2330',exchange:'TWSE',market:'TSE',timeframe:'60',data:rows},'2330','上市');
 env.PREMIUM_DATA_UPSTREAM=sourceUrl;env.PREMIUM_DATA_DISPATCH_TOKEN='SYNTHETIC-V2-ONLY';
 globalThis.fetch=async(url,init)=>{calls++;assert.equal(String(url),sourceUrl+'/api/intraday?id=2330');assert.equal(init.headers['X-Stock-Lens-Reader-Client'],CLIENT);return Response.json(value);};
 const r=await intraday.GET(request('/api/intraday?id=2330',null,cookie));assert.equal(r.status,200);const data=await r.json();assert(data.bars.length>=60);assert(Number.isFinite(cdp.hourlyIndicators(data.bars).ma.MA60.at(-1)));assert.equal(calls,1);
 assert.equal((await intraday.GET(request('/api/intraday?id=2330',null,cookie))).status,200);assert.equal(calls,1);assert.equal((await members.readMember(account.id)).remaining,4);
 delete env.PREMIUM_DATA_UPSTREAM;delete env.PREMIUM_DATA_DISPATCH_TOKEN;
});
test('candidate heatmap reader binds the exact new Site in its request signature, without adopting V1 identity',async()=>{
 const transport=await loadRuntime('lib/heatmap-read-transport.ts',true);
 const {syncSignature}=await loadRuntime('lib/trusted-market-snapshot.ts');
 const oldFetch=globalThis.fetch;
 Object.assign(env,{PREMIUM_DATA_UPSTREAM:sourceUrl,PREMIUM_DATA_DISPATCH_TOKEN:'SYNTHETIC-V2-ONLY',PREMIUM_DATA_SYNC_KEY:'SYNTHETIC-NEW-CLIENT-KEY'});
 globalThis.fetch=async(url,init)=>{
  assert.equal(String(url),sourceUrl+'/api/market-heatmap?protocol=heatmap-v26');
  const h=init.headers,nonce=h['X-Stock-Lens-Sync-Nonce'],stamp=h['X-Stock-Lens-Sync-Time'];
  assert.equal(h['X-Stock-Lens-Reader-Client'],CLIENT);
  assert.equal(h['X-Stock-Lens-Sync-Signature'],await syncSignature(env.PREMIUM_DATA_SYNC_KEY,'heatmap-v26:'+CLIENT+':'+stamp+':'+nonce+':/api/market-heatmap?protocol=heatmap-v26'));
  const body=JSON.stringify({sourceProjectId:'appgprj_6ac7d3e5dd448191a733e606cae4b7b2',universeVersion:'premium-heatmap-v26',stocks:[{symbol:'2330',name:'synthetic contract only'}]});
  return new Response(body,{headers:{'X-Stock-Lens-Sync-Signature':await syncSignature(env.PREMIUM_DATA_SYNC_KEY,nonce+':'+body)}});
 };
 try{assert.equal((await transport.readSourceHeatmap()).stocks[0].symbol,'2330');}
 finally{globalThis.fetch=oldFetch;delete env.PREMIUM_DATA_UPSTREAM;delete env.PREMIUM_DATA_DISPATCH_TOKEN;delete env.PREMIUM_DATA_SYNC_KEY;}
});
test('anonymous/disabled-data/missing-DB/missing-mode refusal has no writes or upstream; authenticated member portal stays usable',async()=>{
 const before=writes(),network=calls;assert.equal((await stock.POST(request('/api/stock?id=2330',{}))).status,401);
 delete env.LOCKED_V2_MARKET_READS_ENABLED;assert.equal((await stock.POST(request('/api/stock?id=2330',{},cookie))).status,503);assert.equal((await auth.GET(request('/api/member',null,cookie))).status,200);
 env.LOCKED_V2_MARKET_READS_ENABLED='1';const actualDB=env.DB;delete env.DB;assert.equal((await auth.POST(request('/api/member',{action:'signup'}))).status,503);env.DB=actualDB;
 env.STOCK_LENS_MODE='unlocked';assert.equal((await auth.GET(request('/api/member',null,cookie))).status,503);env.STOCK_LENS_MODE='locked';
 assert.equal(writes(),before);assert.equal(calls,network);
});
test('new account UUID Admin works without email bootstrap; quota and concurrent last-credit accounting stay atomic',async()=>{
 const owner=await members.createAccount('owner-v2@synthetic.invalid','synthetic owner password');env.MEMBERSHIP_ADMIN_MEMBER_ID=owner.id;
 const login=await auth.POST(request('/api/member',{action:'login',email:owner.email,password:'synthetic owner password'}));assert.equal(login.status,200);const ownerCookie=login.headers.get('Set-Cookie').split(';')[0];assert.equal((await admin.GET(request('/api/admin/members',null,ownerCookie))).status,200);
 db.prepare('UPDATE members SET credits=2 WHERE id=?').run(account.id);
 const results=await Promise.allSettled(['2317','2454','2303'].map(symbol=>members.finishAnalysis(account.id,symbol,'2026-10-16')));assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal((await members.readMember(account.id)).remaining,0);
 assert.equal((await auth.POST(request('/api/member',{action:'logout'},cookie))).status,200);assert.equal((await auth.GET(request('/api/member',null,cookie))).status,401);
});
