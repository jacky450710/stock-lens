import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderToStaticMarkup} from 'react-dom/server';
import {build} from 'esbuild';
import {runtime,loadRuntime} from './v2-runtime.mjs';

const db=runtime(),env=globalThis.__v2env;
const member=await loadRuntime('lib/membership.ts');
const api=await loadRuntime('app/api/admin/members/route.ts');
const auth=await loadRuntime('app/api/member/route.ts');
const ui=await loadRuntime('components/member/member-portal.tsx');
// Exercise the real server page guard; replace only visual client components.
const pageBuild=await build({entryPoints:['app/admin/page.tsx'],bundle:true,platform:'node',format:'esm',jsx:'automatic',write:false,plugins:[{name:'page-request',setup(b){
 b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'page-mock'}));
 b.onResolve({filter:/^next\/headers$/},()=>({path:'headers',namespace:'page-mock'}));
 b.onResolve({filter:/^@\/components\/member\/admin-panel$/},()=>({path:'panel',namespace:'page-mock'}));
 b.onResolve({filter:/premium-theme$/},()=>({path:'theme',namespace:'page-mock'}));
 b.onLoad({filter:/.*/,namespace:'page-mock'},args=>({loader:'tsx',resolveDir:process.cwd(),contents:args.path==='env'?'export const env=globalThis.__v2env':args.path==='headers'?'export async function headers(){return globalThis.__adminPageHeaders}':args.path==='panel'?'export function AdminPanel(){return <main>Jacky 管理後台</main>}':'export function PremiumThemeHeader(){return null}'}));
}}]});
const page=await import('data:text/javascript;base64,'+Buffer.from(pageBuild.outputFiles[0].text).toString('base64'));
const url='https://premium.example/api/admin/members';
const req=(body,cookie='',extra={})=>new Request(url,{method:body?'POST':'GET',headers:{origin:'https://premium.example',cookie,'Content-Type':'application/json',...extra},...(body?{body:JSON.stringify(body)}:{})});
const owner=await member.createAccount('admin@example.com','owner test password');
const trial=await member.createAccount('trial@example.com','trial test password');
const ownerCookie=(await member.createSession(owner.id)).split(';')[0];
const trialCookie=(await member.createSession(trial.id)).split(';')[0];

test('email and legacy bootstrap flags never grant administrator',async()=>{
 env.MEMBERSHIP_OWNER_BOOTSTRAP='1';
 db.prepare('UPDATE email_accounts SET verified=1 WHERE id=?').run(owner.id);
 assert.equal((await member.readMember(owner.id)).role,'member');
 assert.equal((await member.login(owner.email,'owner test password')).role,'member');
 assert.equal((await api.GET(req(null,ownerCookie))).status,403);
 const fresh=await member.createAccount('new@example.com','new account password');
 assert.equal(fresh.role,'member');assert.equal(fresh.quota,5);
});
test('server-pinned account must authenticate; wrong password and forged role headers denied',async()=>{
 env.MEMBERSHIP_ADMIN_MEMBER_ID=owner.id;
 await assert.rejects(()=>member.login(owner.email,'wrong password'),e=>e.status===401);
 assert.equal((await member.readMember(owner.id)).role,'member');
 assert.equal((await api.GET(req(null,'',{'oai-authenticated-user-email':owner.email,'x-role':'admin'}))).status,401);
 assert.equal((await api.GET(req(null,trialCookie,{'x-member-id':owner.id,'x-role':'admin'}))).status,403);
 assert.equal((await member.readMember(owner.id)).role,'member');
});
test('existing authenticated owner session provisions UUID and refreshes member role',async()=>{
 const r=await auth.GET(new Request('https://premium.example/api/member',{headers:{cookie:ownerCookie}}));
 assert.equal(r.status,200);const m=(await r.json()).member;
 assert.equal(m.role,'admin');assert.equal(m.id,owner.id);
 assert.equal(db.prepare('SELECT role FROM members WHERE id=?').get(owner.id).role,'admin');
 assert.equal(db.prepare("SELECT COUNT(*) n FROM admin_actions WHERE action='admin_provision'").get().n,1);
});
test('provisioning is idempotent and does not change trial counters or email verification',async()=>{
 await member.authenticated(req(null,ownerCookie));await member.login(owner.email,'owner test password');
 assert.equal(db.prepare("SELECT COUNT(*) n FROM admin_actions WHERE action='admin_provision'").get().n,1);
 assert.equal((await member.readMember(owner.id)).quota,5);
 assert.equal((await member.readMember(trial.id)).role,'member');
});
test('admin entry appears only for unsuspended database administrator',async()=>{
 const html=m=>renderToStaticMarkup(ui.MemberDetails({data:{member:m,recent:[]}}));
 assert.match(html(await member.readMember(owner.id)),/href="\/admin"/);
 assert.doesNotMatch(html(await member.readMember(trial.id)),/href="\/admin"/);
 assert.doesNotMatch(html({...await member.readMember(owner.id),status:'suspended'}),/href="\/admin"/);
 const page=readFileSync('app/admin/page.tsx','utf8');
 assert.match(page,/await requireAdmin/);assert.match(page,/force-dynamic/);
 assert.ok(page.indexOf('await requireAdmin')<page.indexOf('return <AdminPanel'));
 await assert.rejects(()=>member.requireAdmin(req(null,trialCookie)),e=>e.status===403);
});
test('admin loads own member list and regular member is denied',async()=>{
 const r=await api.GET(req(null,ownerCookie));assert.equal(r.status,200);
 const data=await r.json();assert.ok(data.members.some(m=>m.id===trial.id));
 assert.ok(data.members.every(m=>!('password_hash' in m)&&!('salt' in m)));
 assert.equal((await api.GET(req(null,trialCookie))).status,403);
});
test('direct admin URL server guard hides admin content from anonymous and regular sessions',async()=>{
 for(const cookie of ['',trialCookie]){
  globalThis.__adminPageHeaders=new Headers({cookie});
  const html=renderToStaticMarkup(await page.default());
  assert.match(html,/管理員專用/);assert.doesNotMatch(html,/Jacky 管理後台/);
 }
 globalThis.__adminPageHeaders=new Headers({cookie:ownerCookie});
 assert.match(renderToStaticMarkup(await page.default()),/Jacky 管理後台/);
});
test('test-member quota update persists, reads back, audits once, and rejects unauthorized writes',async()=>{
 const body={memberId:trial.id,action:'set_quota',quota:10,note:'isolated test member',operationId:'premium-quota-test-0001'};
 assert.equal((await api.POST(req(body,trialCookie))).status,403);
 assert.equal((await member.readMember(trial.id)).quota,5);
 assert.equal((await api.POST(req(body,ownerCookie))).status,200);
 assert.equal((await api.POST(req(body,ownerCookie))).status,200);
 const r=await api.GET(new Request(url+'?memberId='+trial.id,{headers:{cookie:ownerCookie}}));
 assert.equal((await r.json()).member.quota,10);
 assert.equal(db.prepare('SELECT credits FROM members WHERE id=?').get(trial.id).credits,10);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM admin_actions WHERE id=?').get(body.operationId).n,1);
});
test('test-member activation persists and rejects cross-origin requests',async()=>{
 const body={memberId:trial.id,action:'activate',days:30,note:'isolated test activation',operationId:'premium-activate-test-0001'};
 assert.equal((await api.POST(req(body,ownerCookie,{origin:'https://evil.example'}))).status,403);
 assert.equal((await api.POST(req(body,ownerCookie))).status,200);
 const m=await member.readMember(trial.id);assert.equal(m.status,'active');assert.ok(m.expires_at>Date.now());
 assert.equal(db.prepare('SELECT COUNT(*) n FROM membership_periods WHERE member_id=?').get(trial.id).n,1);
});
test('suspension and revoked sessions deny administrator access',async()=>{
 db.prepare("UPDATE members SET suspended=1,status='suspended' WHERE id=?").run(owner.id);
 assert.equal((await api.GET(req(null,ownerCookie))).status,403);
 db.prepare("UPDATE members SET suspended=0,status='trial' WHERE id=?").run(owner.id);
 await member.logout(req(null,ownerCookie));assert.equal((await api.GET(req(null,ownerCookie))).status,401);
});
test('separate Site D1 does not inherit credentials or administrator from original database',async()=>{
 const before=JSON.stringify(db.prepare('SELECT id,role,credits FROM members ORDER BY id').all());
 const separate=runtime(),other=await loadRuntime('lib/membership.ts',true);
 const local=await other.createAccount(owner.email,'different site password');
 assert.notEqual(local.id,owner.id);assert.equal(local.role,'member');
 globalThis.__v2env.MEMBERSHIP_ADMIN_MEMBER_ID=owner.id;
 assert.equal((await other.login(local.email,'different site password')).role,'member');
 assert.equal(separate.prepare('SELECT COUNT(*) n FROM members').get().n,1);
 assert.equal(JSON.stringify(db.prepare('SELECT id,role,credits FROM members ORDER BY id').all()),before);
});
