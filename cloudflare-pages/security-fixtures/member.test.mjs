import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {loadRuntime} from './runtime.mjs';
import {securityFixture} from './locked-security-fixture.mjs';
// Replaces OBSOLETE_CONTRACT: local-D1 createAccount/createSession APIs were
// removed by b048086. Exercise the real current Site -> signed Gateway -> PG.
const f=await securityFixture(),{env,access,member,req,pg}=f;
const trial=await f.signup('trial@synthetic.invalid'),expired=await f.signup('expired@synthetic.invalid'),zero=await f.signup('zero@synthetic.invalid');
await pg.query('update locked_v2.email_sessions set expires_at=0 where member_id=$1',[expired.member.id]);
await pg.query('update locked_v2.members set credits=0 where id=$1',[zero.member.id]);
test.after(()=>f.close());
test('mode response never contains delivery configuration, identifiers or credentials',async()=>{
 const {GET}=await loadRuntime('app/api/mode/route.ts',true);
 for(const [cookie,mode] of [['','unauthorized'],[expired.tokenCookie,'unauthorized'],[trial.tokenCookie,'trial']]){
  const response=await GET(req('/api/mode',cookie));
  assert.equal(response.status,200);
  assert.equal(response.headers.get('Cache-Control'),'private, no-store');
  assert.deepEqual(await response.json(),{mode});
 }
});
async function refusal(work,status,{noGateway=false}={}){const before=await f.footprint(),calls=f.operations.length;const r=await work();assert.equal(r.status,status,await r.clone().text());assert.deepEqual(await f.footprint(),before,'denial changed protected data or used local D1/Source');if(noGateway)assert.equal(f.operations.length,calls);return r;}
test('three-state parser and immutable deployment identity remain exact',async()=>{const mode=await loadRuntime('lib/site-mode.ts',true);for(const v of [undefined,null,'','LOCKED','Locked',' locked','locked ','lockd',0,{}])assert.equal(mode.parseSiteMode(v),'invalid');assert.equal(mode.parseSiteMode('locked'),'locked');assert.equal(mode.parseSiteMode('unlocked'),'unlocked');assert.match(readFileSync('lib/deployment-identity.ts','utf8'),/DEPLOYMENT_IDENTITY = 'premium-locked-v2-candidate' as const/);});
test('invalid modes reject every registered API before D1, Gateway or Source',async()=>{try{for(const value of [undefined,'','lockd','LOCKED',' locked','locked ','unlocked']){env.STOCK_LENS_MODE=value;for(const path of Object.keys(access.LOCKED_API_POLICY)){const r=await refusal(()=>access.checkLockedRequest(req(path)),503,{noGateway:true});assert.equal((await r.json()).errorCode,'SITE_MODE_CONFIGURATION_INVALID');}}}finally{env.STOCK_LENS_MODE='locked';}});
test('anonymous, expired and forged sessions cannot obtain member content or charge',async()=>{for(const cookie of ['',expired.tokenCookie,'stock_lens_session=forged'])for(const [path,policy]of Object.entries(access.LOCKED_API_POLICY)){if(['authentication','mode'].includes(policy))continue;await refusal(()=>access.checkLockedRequest(req(path+'?id=2330',cookie)),['source-only','denied'].includes(policy)?403:401);}});
test('zero quota and expired membership fail the authoritative date entitlement',async()=>{
 await assert.rejects(()=>member.canReadStock(req('/api/stock',zero.tokenCookie),'2317','2026-10-16'),e=>e.status===402);
 const a=await f.signup('expired-membership@synthetic.invalid');
 await pg.query("update locked_v2.members set status='active',expires_at=1 where id=$1",[a.member.id]);
 await assert.rejects(()=>member.canReadStock(req('/api/stock',a.tokenCookie),'2330','2026-10-16'),e=>e.status===403);
});
test('regular members and forged admin headers cannot provision or mutate quota',async()=>{for(const path of ['/api/admin/members','/api/admin/data-update','/api/admin/writer-diagnostics','/api/consistency-audit'])await refusal(()=>access.checkLockedRequest(req(path,trial.tokenCookie,'GET',null,{'x-role':'admin','x-member-id':trial.member.id})),403);const admin=await loadRuntime('app/api/admin/members/route.ts',true);await refusal(()=>admin.POST(req('/api/admin/members',trial.tokenCookie,'POST',{action:'set_quota',quota:999})),403);});
test('auth rejects cross-origin signup and invalid credentials without account/analysis changes',async()=>{const auth=await loadRuntime('app/api/member/route.ts',true);await refusal(()=>auth.POST(req('/api/member','','POST',{action:'signup'},{origin:'https://evil.invalid'})),403,{noGateway:true});await refusal(()=>auth.POST(req('/api/member','','POST',{action:'login',email:trial.member.email,password:'wrong-password'})),401);await refusal(()=>auth.GET(req('/api/member')),401,{noGateway:true});});
test('same member, stock and date consumes exactly once including concurrent requests',async()=>{const a=await f.signup('repeat@synthetic.invalid'),request=req('/api/stock',a.tokenCookie,'POST');const results=await Promise.allSettled(Array.from({length:8},()=>member.finishAnalysis(a.member.id,'2330','2026-10-16',request)));assert(results.every(r=>r.status==='fulfilled'));assert.equal((await member.authenticated(request)).used,1);assert.equal((await member.authenticated(request)).remaining,4);});
test('one remaining credit admits one distinct stock while preserving already entitled analysis',async()=>{const a=await f.signup('race@synthetic.invalid'),request=req('/api/stock',a.tokenCookie,'POST');await pg.query('update locked_v2.members set credits=1 where id=$1',[a.member.id]);const results=await Promise.allSettled(['2330','2317','2454','2303'].map(id=>member.finishAnalysis(a.member.id,id,'2026-10-16',request)));assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert(results.filter(r=>r.status==='rejected').every(r=>r.reason.status===402));const winner=(await pg.query('select stock_id from locked_v2.member_analyses where member_id=$1',[a.member.id])).rows[0].stock_id;await member.canReadStock(request,winner,'2026-10-16');await assert.rejects(()=>member.canReadStock(request,'8996','2026-10-16'),e=>e.status===402);});
test('unknown APIs deny access and successful wrappers force private no-store',async()=>{await refusal(()=>access.checkLockedRequest(req('/api/new-unreviewed-route',trial.tokenCookie)),403,{noGateway:true});const handler=access.withLockedApi(()=>new Response('synthetic',{headers:{'Cache-Control':'public, max-age=300'}})),r=await handler(req('/api/mode'));assert.equal(r.status,200);assert.equal(r.headers.get('Cache-Control'),'private, no-store');});
function files(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(dir+'/'+e.name):[dir+'/'+e.name]);}
test('all actual API methods remain explicitly registered and route-locally guarded',()=>{const routes=files('app/api').filter(p=>p.endsWith('/route.ts'));assert.equal(routes.length,28);
 assert.ok(routes.includes('app/api/youtube-analysis/route.ts'));
 assert.equal(access.LOCKED_API_POLICY['/api/youtube-analysis'],'member');
 assert.ok(routes.includes('app/api/tdcc/route.ts'));
 assert.equal(access.LOCKED_API_POLICY['/api/tdcc'],'stock');
 assert.equal(access.LOCKED_API_POLICY['/api/tdcc-summary'],'member');
 for(const file of routes){let source=readFileSync(file,'utf8');const path='/'+file.slice(4,-9);assert(access.LOCKED_API_POLICY[path],path);if(path==='/api/member-postgres'){assert.match(source,/^export \{GET,POST\} from '\.\.\/member\/route';$/m);source=readFileSync('app/api/member/route.ts','utf8');}assert.match(source,/import \{withLockedApi\}/);assert.doesNotMatch(source,/export async function (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)/);const methods=[...source.matchAll(/export const (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s*=([^;]+);/g)];assert(methods.length);assert(methods.every(m=>m[2].startsWith('withLockedApi(')));}});
test('actual handlers reject invalid config/anonymous callers before original data/body/cache logic',async()=>{try{for(const file of files('app/api').filter(p=>p.endsWith('/route.ts'))){const route=await loadRuntime(file,true),path='/'+file.slice(4,-9),policy=access.LOCKED_API_POLICY[path];for(const method of ['GET','HEAD','POST'])if(route[method]){env.STOCK_LENS_MODE='unlocked';await refusal(()=>route[method](req(path+'?id=2330&symbol=2330','',method)),503,{noGateway:true});env.STOCK_LENS_MODE='locked';if(!['authentication','mode'].includes(policy))await refusal(()=>route[method](req(path+'?id=2330&symbol=2330','',method)),policy==='source-only'?403:401,{noGateway:true});}}}finally{env.STOCK_LENS_MODE='locked';}});

test('signed HttpOnly host cookie is required before any Gateway access',async()=>{
 assert.match(trial.cookie,/^__Host-stock_lens_session=v1\./);
 assert.match(trial.cookie,/Path=\/; HttpOnly; Secure; SameSite=Lax/);
 assert.doesNotMatch(trial.cookie,/Domain=/i);
 const validToken=trial.tokenCookie.slice(trial.tokenCookie.indexOf('=')+1).split('.')[1];
 const altered=trial.tokenCookie.slice(0,-1)+(trial.tokenCookie.endsWith('0')?'1':'0');
 for(const cookie of ['stock_lens_session='+validToken,altered,trial.tokenCookie+'; '+trial.tokenCookie]){
  for(const method of ['GET','POST']){
   await refusal(()=>access.checkLockedRequest(req('/api/today-dashboard',cookie,method)),401,{noGateway:true});
  }
 }
 assert.equal((await member.authenticated(req('/api/member',trial.tokenCookie))).id,trial.member.id);
 const auth=await loadRuntime('app/api/member/route.ts',true);
 const logout=await auth.POST(req('/api/member',altered,'POST',{action:'logout'}));
 assert.equal(logout.status,200);
 assert.match(logout.headers.get('Set-Cookie'),/__Host-stock_lens_session=; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=0/);
});
test('wrong and missing accounts have identical errors and database cooldown',async()=>{
 const a=await f.signup('limited@synthetic.invalid'),auth=await loadRuntime('app/api/member/route.ts',true);
 const snapshot=await f.footprint();
 const login=async(email,password='Wrong-password-2026')=>auth.POST(req('/api/member','','POST',{action:'login',email,password}));
 const other='unknown-for-cooldown@synthetic.invalid';
 for(let i=0;i<10;i++){
  const known=await login(a.member.email),unknown=await login(other);
  assert.equal(known.status,401); assert.equal(unknown.status,401);
  const error=await known.json();
  assert.deepEqual(error,await unknown.json()); assert.equal(error.error,'帳號或密碼錯誤');
 }
 for(const email of [a.member.email,other]){
  const limited=await login(email,'Synthetic-password-2026');
  assert.equal(limited.status,429);
  assert.equal((await limited.json()).errorCode,'RATE_LIMITED');
 }
 assert.deepEqual(await f.footprint(),snapshot);
 await pg.query("update locked_v2.gateway_rate_limits set window_ms=0 where key=$1",['credential_lookup:'+a.member.email]);
 assert.equal((await login(a.member.email,'Synthetic-password-2026')).status,200);
});
test('the third device evicts the oldest session; suspension and password changes revoke every session',async()=>{
 const a=await f.signup('devices@synthetic.invalid');
 const login=async()=>(await f.adapter.credentials('login',a.member.email,'Synthetic-password-2026')).cookie.split(';')[0];
 const second=await login(),third=await login();
 const state=await loadRuntime('app/api/member/route.ts',true);
 const check=cookie=>state.GET(req('/api/member',cookie));
 assert.equal((await check(a.tokenCookie)).status,401);
 for(const cookie of [second,third])assert.equal((await check(cookie)).status,200);
 await pg.query("update locked_v2.members set status='suspended',suspended=1 where id=$1",[a.member.id]);
 for(const cookie of [second,third])assert.equal((await check(cookie)).status,401);
 await pg.query("update locked_v2.members set status='trial',suspended=0 where id=$1",[a.member.id]);
 assert.equal((await check(third)).status,401);
 const fourth=await login(),before=(await pg.query('select password_hash from locked_v2.email_accounts where id=$1',[a.member.id])).rows[0].password_hash;
 await pg.query('update locked_v2.email_accounts set password_hash=$1 where id=$2',['a'.repeat(64),a.member.id]);
 assert.equal((await check(fourth)).status,401);
 await assert.rejects(()=>pg.query('select public.locked_v2_gateway($1,$2,$3)',[
  f.env.LOCKED_V2_SITE_ID,'login_session',{id:a.member.id,tokenHash:'b'.repeat(64),credentialHash:before},
 ]),/INVALID_LOGIN/);
});
