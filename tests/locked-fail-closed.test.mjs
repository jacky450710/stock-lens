import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {runtime,loadRuntime} from './v2-runtime.mjs';

// Every database below is a fresh in-memory SQLite instance using the existing
// migrations. No production credentials, database or network are available.
const db=runtime(),env=globalThis.__v2env;
const mode=await loadRuntime('lib/site-mode.ts');
const member=await loadRuntime('lib/membership.ts');
const access=await loadRuntime('lib/locked-request-access.ts');
const auth=await loadRuntime('app/api/member/route.ts');
const admin=await loadRuntime('app/api/admin/members/route.ts');
const upstream=[];globalThis.fetch=async(...args)=>{upstream.push(String(args[0]));throw Error('NETWORK_DISABLED_IN_TEST');};
const total=()=>Number(db.prepare('SELECT total_changes() n').get().n);
const request=(path,cookie='',method='GET',body,headers={})=>new Request('https://locked.example'+path,{method,headers:{cookie,origin:'https://locked.example','Content-Type':'application/json',...headers},...(body?{body:JSON.stringify(body)}:{})});
const trial=await member.createAccount('trial@synthetic.invalid','synthetic test password');
const regularCookie=(await member.createSession(trial.id)).split(';')[0];
const expired=await member.createAccount('expired@synthetic.invalid','synthetic test password');
const expiredCookie=(await member.createSession(expired.id)).split(';')[0];
db.prepare('UPDATE email_sessions SET expires_at=0 WHERE member_id=?').run(expired.id);
const quota=await member.createAccount('zero@synthetic.invalid','synthetic test password');
const zeroCookie=(await member.createSession(quota.id)).split(';')[0];
db.prepare('UPDATE members SET credits=0 WHERE id=?').run(quota.id);

async function refusal(work,status){const before=total(),network=upstream.length;const r=await work();assert.equal(r.status,status);assert.equal(total(),before,'refusal changed SQLite');assert.equal(upstream.length,network,'refusal contacted upstream');return r;}

test('three-state parser is exact; runtime/public variables cannot change build identity',()=>{
 for(const v of [undefined,null,'','LOCKED','Locked',' locked','locked ','lockd',0,{}])assert.equal(mode.parseSiteMode(v),'invalid');
 assert.equal(mode.parseSiteMode('locked'),'locked');assert.equal(mode.parseSiteMode('unlocked'),'unlocked');
 assert.match(readFileSync('lib/deployment-identity.ts','utf8'),/DEPLOYMENT_IDENTITY = 'premium-locked-v2' as const/);
 for(const v of [undefined,'','unlocked','LOCKED','locked ']){env.STOCK_LENS_MODE=v;env.NEXT_PUBLIC_STOCK_LENS_MODE='locked';env.DEPLOYMENT_IDENTITY='unlocked';assert.throws(()=>mode.locked(),/SITE_MODE_CONFIGURATION_INVALID/);}
 env.STOCK_LENS_MODE='locked';assert.equal(mode.locked(),true);
});
test('missing, empty, misspelled, case/whitespace and unlocked modes reject every API before D1',async()=>{
 const original=env.DB;let prepares=0;env.DB={prepare(){prepares++;throw Error('DB_MUST_NOT_BE_ACCESSED');}};
 try{for(const value of [undefined,'','lockd','LOCKED',' locked','locked ','unlocked']){
  env.STOCK_LENS_MODE=value;
  for(const path of Object.keys(access.LOCKED_API_POLICY)){
   const r=await access.checkLockedRequest(request(path));assert.equal(r.status,503,path);assert.equal((await r.json()).error,'SITE_MODE_CONFIGURATION_INVALID');
  }
  await assert.rejects(()=>member.createAccount('never@synthetic.invalid','synthetic test password'),/SITE_MODE_CONFIGURATION_INVALID/);
  await assert.rejects(()=>member.authenticated(request('/api/member',regularCookie)),/SITE_MODE_CONFIGURATION_INVALID/);
 }assert.equal(prepares,0);assert.equal(upstream.length,0);
 }finally{env.DB=original;env.STOCK_LENS_MODE='locked';}
});
test('anonymous, expired and forged sessions are rejected with no writes or upstream',async()=>{
 for(const cookie of ['',expiredCookie,'stock_lens_session=forged'])for(const path of Object.keys(access.LOCKED_API_POLICY)){
  if(['authentication','mode'].includes(access.LOCKED_API_POLICY[path]))continue;
  const status=access.LOCKED_API_POLICY[path]==='source-only'?403:401;
  await refusal(()=>access.checkLockedRequest(request(path+'?id=2330',cookie)),status);
 }
});
test('zero quota denies new stocks, suspended and expired memberships deny requests',async()=>{
 for(const path of ['/api/stock','/api/intraday','/api/quote','/api/stock-summary','/api/peer-pe'])await refusal(()=>access.checkLockedRequest(request(path+'?id=2317',zeroCookie)),402);
 for(const [state,expiry] of [['suspended',0],['active',1]]){
  db.prepare('UPDATE members SET status=?,expires_at=? WHERE id=?').run(state,expiry,trial.id);
  await refusal(()=>access.checkLockedRequest(request('/api/stock?id=2330',regularCookie)),403);
 }
 db.prepare("UPDATE members SET status='trial',expires_at=0 WHERE id=?").run(trial.id);
});
test('regular/forged administrators and cross-origin mutations cannot provision or write',async()=>{
 env.MEMBERSHIP_ADMIN_MEMBER_ID=trial.id;
 for(const path of ['/api/admin/members','/api/admin/data-update','/api/admin/writer-diagnostics','/api/consistency-audit']){
  await refusal(()=>access.checkLockedRequest(request(path,regularCookie,'GET',undefined,{'x-role':'admin','x-member-id':trial.id})),403);
 }
 await refusal(()=>admin.POST(request('/api/admin/members',regularCookie,'POST',{action:'set_quota',quota:999})),403);
 await refusal(()=>auth.POST(request('/api/member',regularCookie,'POST',{action:'signup'},{origin:'https://evil.invalid'})),403);
 delete env.MEMBERSHIP_ADMIN_MEMBER_ID;
 assert.equal((await member.readMember(trial.id)).role,'member');
});
test('auth routes still reject invalid passwords without modifying SQLite',async()=>{
 await refusal(()=>auth.POST(request('/api/member','','POST',{action:'login',email:trial.email,password:'wrong password'})),401);
 await refusal(()=>auth.GET(request('/api/member')),401);
});
test('same member, stock and date charges once, including concurrent repeats',async()=>{
 const m=await member.createAccount('repeat@synthetic.invalid','synthetic test password');
 const result=await Promise.allSettled(Array.from({length:8},()=>member.finishAnalysis(m.id,'2330','2026-10-16')));
 assert.ok(result.every(r=>r.status==='fulfilled'));
 assert.equal((await member.readMember(m.id)).used,1);
 await member.finishAnalysis(m.id,'2330','2026-10-16');assert.equal((await member.readMember(m.id)).remaining,4);
});
test('one remaining credit admits exactly one of concurrent different-stock analyses',async()=>{
 const m=await member.createAccount('race@synthetic.invalid','synthetic test password');db.prepare('UPDATE members SET credits=1 WHERE id=?').run(m.id);
 const result=await Promise.allSettled(['2330','2317','2454','2303'].map(id=>member.finishAnalysis(m.id,id,'2026-10-16')));
 assert.equal(result.filter(r=>r.status==='fulfilled').length,1);
 assert.ok(result.filter(r=>r.status==='rejected').every(r=>r.reason.status===402));
 assert.equal((await member.readMember(m.id)).used,1);
 const winner=db.prepare('SELECT stock_id FROM member_analyses WHERE member_id=?').get(m.id).stock_id;
 const before=total();await assert.rejects(()=>member.finishAnalysis(m.id,'8996','2026-10-16'),e=>e.status===402);assert.equal(total(),before);
 // Exhausted members may still read the previously authorized symbol/date.
 const cookie=(await member.createSession(m.id)).split(';')[0];
 db.prepare('INSERT INTO data_snapshots(key,payload,data_date,updated_at) VALUES (?,?,?,?)').run('stock:'+winner,JSON.stringify({bars:[{date:'2026-10-16'}]}),'2026-10-16',Date.now());
 assert.equal((await access.checkLockedRequest(request('/api/intraday?id='+winner,cookie))).status,503); // entitled, but V2 market not yet configured
});
test('unknown APIs are denied, and protected success responses cannot be publicly cached',async()=>{
 await refusal(()=>access.checkLockedRequest(request('/api/new-unreviewed-route',regularCookie)),403);
 const handler=access.withLockedApi(async()=>new Response('synthetic',{headers:{'Cache-Control':'public, max-age=300'}}));
 const r=await handler(request('/api/member',regularCookie));assert.equal(r.status,200);assert.equal(r.headers.get('Cache-Control'),'private, no-store');
});
function files(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(dir+'/'+e.name):[dir+'/'+e.name]);}
test('every actual API method has route-local wrapper and explicit registry entry',()=>{
 const routes=files('app/api').filter(p=>p.endsWith('/route.ts'));
 assert.equal(routes.length,22);
 for(const file of routes){const source=readFileSync(file,'utf8'),path='/'+file.slice(4,-9);assert.ok(access.LOCKED_API_POLICY[path],path);assert.match(source,/import \{withLockedApi\}/);
  assert.doesNotMatch(source,/export async function (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)/);
  const methods=[...source.matchAll(/export const (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s*=([^;]+);/g)];assert.ok(methods.length,file);assert.ok(methods.every(m=>m[2].startsWith('withLockedApi(')),file);
 }
});

test('actual route handlers reject anonymous/invalid config before body, data, cache or provider work',async()=>{
 for(const file of files('app/api').filter(p=>p.endsWith('/route.ts'))){
  const route=await loadRuntime(file);const path='/'+file.slice(4,-9),policy=access.LOCKED_API_POLICY[path];
  for(const method of ['GET','POST'])if(route[method]){
   env.STOCK_LENS_MODE='unlocked';await refusal(()=>route[method](request(path+'?id=2330&symbol=2330','',method)),503);
   env.STOCK_LENS_MODE='locked';
   if(!['authentication','mode'].includes(policy))await refusal(()=>route[method](request(path+'?id=2330&symbol=2330','',method)),policy==='source-only'?403:401);
  }
 }
});
