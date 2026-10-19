import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runtime,loadRuntime} from './v2-runtime.mjs';

let network=0;globalThis.fetch=async()=>{network++;throw Error('NO_EXTERNAL_NETWORK_ALLOWED');};
const request=(path,body,cookie='',origin='https://v2.synthetic.invalid')=>new Request('https://v2.synthetic.invalid'+path,{method:body?'POST':'GET',headers:{origin,cookie,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
const credentials={email:'new-v2@synthetic.invalid',password:'synthetic-v2-password',passwordConfirm:'synthetic-v2-password'};

test('real auth routes persist only in independent local V2 SQLite, never a simulated V1 ledger',async()=>{
 // Both ledgers below are synthetic. No production database is opened or read.
 const v1=runtime(),original=await loadRuntime('lib/membership.ts',true);
 const oldMember=await original.createAccount(credentials.email,'different synthetic password');
 const originalState=JSON.stringify(v1.prepare('SELECT * FROM members').all());
 const dir=mkdtempSync(join(tmpdir(),'locked-v2-isolated-')),path=join(dir,'test.sqlite');
 let db;
 try{
  db=runtime({path});const env=globalThis.__v2env;
  const auth=await loadRuntime('app/api/member/route.ts',true);
  const member=await loadRuntime('lib/membership.ts',true);
  const admin=await loadRuntime('app/api/admin/members/route.ts',true);
  const signup=await auth.POST(request('/api/member',{action:'signup',...credentials}));
  assert.equal(signup.status,200);const account=(await signup.json()).member;
  assert.notEqual(account.id,oldMember.id);assert.equal(account.role,'member');assert.equal(account.remaining,5);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM members').get().n,1);
  const cookie=signup.headers.get('Set-Cookie').split(';')[0];
  assert.match(signup.headers.get('Set-Cookie'),/HttpOnly; Secure; SameSite=Strict/);
  assert(!signup.headers.get('Set-Cookie').includes('Domain='));
  const before=Number(db.prepare('SELECT total_changes() n').get().n);
  assert.equal((await auth.POST(request('/api/member',{action:'login',email:credentials.email,password:'wrong'}))).status,401);
  assert.equal((await auth.POST(request('/api/member',{action:'signup',...credentials},'', 'https://evil.invalid'))).status,403);
  assert.equal((await auth.GET(request('/api/member',null,'stock_lens_session=forged'))).status,401);
  assert.equal((await admin.GET(request('/api/admin/members',null,cookie))).status,403);
  assert.equal(Number(db.prepare('SELECT total_changes() n').get().n),before);
  const login=await auth.POST(request('/api/member',{action:'login',...credentials}));assert.equal(login.status,200);
  const session=login.headers.get('Set-Cookie').split(';')[0];
  await Promise.all(Array.from({length:8},()=>member.finishAnalysis(account.id,'2330','2026-10-16')));
  assert.equal((await member.readMember(account.id)).remaining,4);
  db.prepare('UPDATE members SET credits=2 WHERE id=?').run(account.id);
  const race=await Promise.allSettled(['2317','2454','2303','8996'].map(symbol=>member.finishAnalysis(account.id,symbol,'2026-10-16')));
  assert.equal(race.filter(r=>r.status==='fulfilled').length,1);
  assert.equal((await member.readMember(account.id)).remaining,0);
  // UUID of an authenticated, independently created synthetic administrator.
  const owner=await member.createAccount('v2-owner@synthetic.invalid','synthetic-owner-password');
  env.MEMBERSHIP_ADMIN_MEMBER_ID=owner.id;
  const ownerLogin=await auth.POST(request('/api/member',{action:'login',email:owner.email,password:'synthetic-owner-password'}));
  assert.equal(ownerLogin.status,200);const ownerCookie=ownerLogin.headers.get('Set-Cookie').split(';')[0];
  const list=await admin.GET(request('/api/admin/members',null,ownerCookie));assert.equal(list.status,200);
  assert.equal((await list.json()).members.length,2);
  const operation={memberId:account.id,action:'set_quota',quota:9,note:'synthetic V2 only',operationId:'v2-isolated-quota-0001'};
  for(let i=0;i<2;i++)assert.equal((await admin.POST(request('/api/admin/members',operation,ownerCookie))).status,200);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM admin_actions WHERE id=?').get(operation.operationId).n,1);
  assert.equal((await auth.POST(request('/api/member',{action:'logout'},session))).status,200);
  assert.equal((await auth.GET(request('/api/member',null,session))).status,401);
  db.prepare('UPDATE email_sessions SET expires_at=0 WHERE member_id=?').run(account.id);
  assert.equal((await auth.GET(request('/api/member',null,cookie))).status,401);
  db.close();db=runtime({path,initialize:false});
  assert.equal(db.prepare('SELECT credits FROM members WHERE id=?').get(account.id).credits,9);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM members').get().n,2);
  assert.equal(JSON.stringify(v1.prepare('SELECT * FROM members').all()),originalState);
  assert.equal(network,0);
 }finally{db?.close();v1.close();rmSync(dir,{recursive:true,force:true});}
});

test('V2 rejects inherited external credentials before DB, and data/operation admission stays closed',async()=>{
 const db=runtime(),env=globalThis.__v2env;
 const api=await loadRuntime('app/api/member/route.ts',true);
 const mode=await loadRuntime('lib/site-mode.ts',true);
 const policy=await loadRuntime('lib/locked-v2-isolation.ts',true);
 const real=env.DB;env.DB={prepare(){throw Error('UNEXPECTED_DATABASE_ACCESS');}};
 try{
  for(const key of ['PREMIUM_DATA_UPSTREAM','PREMIUM_DATA_DISPATCH_TOKEN','PREMIUM_DATA_SYNC_KEY','MARKET_SYNC_UPSTREAM','FUGLE_API_KEY','INTRADAY_FUGLE_FALLBACK','INTRADAY_FUGLE_CONTRACT','RESEND_API_KEY','AUTH_EMAIL_FROM']){
   env[key]='synthetic sentinel, not a secret';
   assert.throws(()=>mode.assertSiteConfiguration(),/NOT_AUTHORIZED/);
   const response=await api.POST(request('/api/member',{action:'signup',...credentials}));assert.equal(response.status,503);
   assert(!JSON.stringify(await response.json()).includes('sentinel'));delete env[key];
  }
  for(const path of ['/api/stock','/api/intraday','/api/market-heatmap','/internal/data-update','/internal/premium-data-export','/internal/trusted-market-snapshot','/mcp','/api/admin/writer-diagnostics'])assert.equal(policy.v2CapabilityDenied(path).status,503);
  for(const path of ['/','/account','/admin','/api/mode','/api/member','/api/admin/members'])assert.equal(policy.v2CapabilityDenied(path),null);
  assert.equal(network,0);
 }finally{env.DB=real;db.close();}
});

test('V2 manifest has no old Site target; schema, market math and original transport remain reusable',()=>{
 const hosting=JSON.parse(readFileSync('.openai/hosting.json'));
 assert.deepEqual(hosting,{d1:'DB',r2:null,project_id:null});
 const plan=JSON.parse(readFileSync('deployment/premium-locked-v2.json'));
 assert.equal(plan.targetSiteId,null);assert.equal(plan.deploymentReady,false);
 assert.equal(plan.databaseIsolation,'not-platform-verified');
 assert.equal(plan.membership,'independent-v2-test-ledger');
 const worker=readFileSync('worker/index.ts','utf8');
 assert(!/runUpdateStep|ctx\.waitUntil\(|refreshRevenueHistory|premiumExportResponse/.test(worker));
 assert.match(worker,/async scheduled\(\)\{return;\}/);
});

test('all admitted V2 market routes refuse before handlers, writes, quota charges or upstream',async()=>{
 const db=runtime(),member=await loadRuntime('lib/membership.ts',true);
 const access=await loadRuntime('lib/locked-request-access.ts',true);
 const account=await member.createAccount('closed-data@synthetic.invalid','synthetic test password');
 const cookie=(await member.createSession(account.id)).split(';')[0];
 const before=Number(db.prepare('SELECT total_changes() n').get().n);
 try{
  for(const [path,policy] of Object.entries(access.LOCKED_API_POLICY)){
   if(['authentication','mode'].includes(policy))continue;
   const wrapped=access.withLockedApi(()=>{throw Error('UNAUTHORIZED_HANDLER_REACHED');});
   const response=await wrapped(request(path+'?id=2330',null,cookie));
   assert.equal(response.status,policy==='admin'||policy==='source-only'?403:503,path);
  }
  assert.equal(Number(db.prepare('SELECT total_changes() n').get().n),before);
  assert.equal((await member.readMember(account.id)).remaining,5);assert.equal(network,0);
 }finally{db.close();}
});
