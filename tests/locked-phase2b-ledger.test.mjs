import test from 'node:test';import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';import {createHash} from 'node:crypto';
import {runtime,loadRuntime} from './v2-runtime.mjs';
const db=runtime(),member=await loadRuntime('lib/membership.ts'),auth=await loadRuntime('app/api/member/route.ts');
let externalRequests=0;globalThis.fetch=async()=>{externalRequests++;throw Error('NO_EXTERNAL_REQUESTS');};
const req=(origin,body,cookie='')=>new Request(origin+'/api/member',{method:body?'POST':'GET',headers:{origin,cookie,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
const password='synthetic acceptance password';let account,oldCookie,newCookie;
const changes=()=>Number(db.prepare('SELECT total_changes() n').get().n);
// Conditional ledger tests: both adapters intentionally use ONE synthetic DB.
// They do NOT prove that two actual ChatGPT Sites can share a D1 or RPC service.
test('same synthetic authority preserves identity and credits on re-login from another origin',async()=>{
 const signup=await auth.POST(req('https://old.synthetic.invalid',{action:'signup',email:'ledger@synthetic.invalid',password,passwordConfirm:password}));
 assert.equal(signup.status,200);account=(await signup.json()).member;oldCookie=signup.headers.get('Set-Cookie').split(';')[0];
 await member.finishAnalysis(account.id,'2330','2026-10-16');
 const login=await auth.POST(req('https://new.synthetic.invalid',{action:'login',email:account.email,password}));
 assert.equal(login.status,200);const next=(await login.json()).member;newCookie=login.headers.get('Set-Cookie').split(';')[0];
 assert.equal(next.id,account.id);assert.equal(next.remaining,4);assert.notEqual(newCookie,oldCookie);
 assert.match(login.headers.get('Set-Cookie'),/HttpOnly; Secure; SameSite=Strict/);assert.doesNotMatch(login.headers.get('Set-Cookie'),/Domain=/i);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM members').get().n,1);
});
test('two clients with one ledger do not charge a previously analyzed date twice',async()=>{
 const old=await member.authenticated(req('https://old.synthetic.invalid',null,oldCookie));
 const next=await member.authenticated(req('https://new.synthetic.invalid',null,newCookie));
 await Promise.all([member.finishAnalysis(old.id,'2330','2026-10-16'),member.finishAnalysis(next.id,'2330','2026-10-16')]);
 assert.equal((await member.readMember(account.id)).used,1);
});
test('two-client concurrent distinct analyses share one final credit atomically',async()=>{
 const m=await member.createAccount('last-credit@synthetic.invalid',password);db.prepare('UPDATE members SET credits=1 WHERE id=?').run(m.id);
 const result=await Promise.allSettled(['2330','2454'].map(id=>member.finishAnalysis(m.id,id,'2026-10-16')));
 assert.equal(result.filter(r=>r.status==='fulfilled').length,1);assert.equal(result.filter(r=>r.status==='rejected'&&r.reason.status===402).length,1);
 assert.equal((await member.readMember(m.id)).remaining,0);
});
test('re-login does not grant role and CSRF/forged identity refusals have zero writes',async()=>{
 const start=changes();const denied=await auth.POST(req('https://new.synthetic.invalid',{action:'login',email:account.email,password:'wrong'}));assert.equal(denied.status,401);assert.equal(changes(),start);
 const csrf=new Request('https://new.synthetic.invalid/api/member',{method:'POST',headers:{origin:'https://old.synthetic.invalid','Content-Type':'application/json'},body:JSON.stringify({action:'login',email:account.email,password})});
 assert.equal((await auth.POST(csrf)).status,403);assert.equal(changes(),start);
 const spoof=new Request('https://new.synthetic.invalid/api/member',{headers:{'x-member-id':account.id,'x-role':'admin'}});
 assert.equal((await auth.GET(spoof)).status,401);assert.equal(changes(),start);assert.equal((await member.readMember(account.id)).role,'member');assert.equal(externalRequests,0);
});
test('synthetic SQLite snapshot restores schema, FK checks and exact ledger without production data',()=>{
 const dir=mkdtempSync(join(tmpdir(),'stock-lens-synthetic-restore-'));let restored;
 try{
  const path=join(dir,'synthetic-only.sqlite');db.exec("VACUUM INTO '"+path.replaceAll("'","''")+"'");
  const hash=createHash('sha256').update(readFileSync(path)).digest('hex');assert.equal(hash.length,64);
  restored=new DatabaseSync(path,{readOnly:true});
  const schema=d=>d.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all();
  assert.deepEqual(schema(restored),schema(db));
  for(const table of ['members','email_accounts','email_sessions','member_analyses','analysis_history','admin_actions','membership_periods'])assert.deepEqual(restored.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all(),db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all());
  assert.equal(restored.prepare('PRAGMA integrity_check').get().integrity_check,'ok');assert.deepEqual(restored.prepare('PRAGMA foreign_key_check').all(),[]);
  assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'),hash);
 }finally{restored?.close();rmSync(dir,{recursive:true,force:true});}
});
