import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {cloudflareFailure,safeFailure,nestedFailure,pinnedWranglerEntry,wranglerInvocation,requireProcessSuccess,WRANGLER_VERSION} from '../scripts/remote-backup-runtime.mjs';
test('stdout-only JSON API errors fail even on exit zero, without exposing error messages',()=>{
 for(const status of [0,1]){
  const stdout=JSON.stringify({success:false,status:403,errors:[{code:10000,message:'Bearer synthetic-key https://private.invalid/?signature=private'}]});
  assert.throws(()=>requireProcessSuccess({status,stdout,stderr:''},'schema-before'),e=>{
   const d=e.diagnostic;assert.equal(d.errorClass,'CLOUDFLARE_API_ERROR');assert.deepEqual(d.apiCodes,[10000]);assert.equal(d.httpStatus,403);assert.equal(d.stderrBytes,0);
   assert.ok(!/synthetic-key|private.invalid|signature|Bearer/.test(JSON.stringify(d)));
   assert.deepEqual(nestedFailure(JSON.stringify(d)).apiCodes,[10000]);return true;
  });
 }
});
test('Wrangler JSON error envelope, missing codes, malformed output and Windows failfast remain distinct',()=>{
 assert.equal(safeFailure({status:1,stdout:JSON.stringify({error:{text:'private secret',notes:[]}})},'schema-before').errorClass,'WRANGLER_JSON_ERROR');
 assert.deepEqual(cloudflareFailure(JSON.stringify({error:'private Bearer hidden [code: 10000]'})).apiCodes,[10000]);
 assert.equal(cloudflareFailure('{invalid'),null);assert.equal(cloudflareFailure('[{"success":true,"results":[]}]'),null);
 assert.equal(safeFailure({status:3221226505,stdout:'{"error":{"code":10000}}'},'counts-after-quotes').errorClass,'WINDOWS_FAIL_FAST');
 assert.deepEqual(cloudflareFailure('{"success":false,"errors":[{"code":"token"},{"code":-1}]}').apiCodes,[]);
});
test('pinned package resolution rejects missing, wrong version or altered bin; no project/PATH fallback',()=>{
 const dir=mkdtempSync(join(tmpdir(),'stock-lens-cli-'));try{
  assert.throws(()=>pinnedWranglerEntry(dir),/INSTALL_REQUIRED/);
  const pkg=join(dir,'node_modules/wrangler');mkdirSync(join(pkg,'bin'),{recursive:true});writeFileSync(join(pkg,'bin/wrangler.js'),'');
  for(const m of [{name:'wrangler',version:'4.92.0',bin:{wrangler:'./bin/wrangler.js'}},{name:'wrangler',version:WRANGLER_VERSION,bin:{wrangler:'../../untrusted.js'}}]){
   writeFileSync(join(pkg,'package.json'),JSON.stringify(m));assert.throws(()=>pinnedWranglerEntry(dir),/PACKAGE_MISMATCH/);
  }
  writeFileSync(join(pkg,'package.json'),JSON.stringify({name:'wrangler',version:WRANGLER_VERSION,bin:{wrangler:'./bin/wrangler.js'}}));
  assert.equal(pinnedWranglerEntry(dir),join(pkg,'bin/wrangler.js'));
  assert.throws(()=>wranglerInvocation('npm.cmd',['--version']),/DIRECT_WRANGLER_ENTRY_REQUIRED/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('actual isolated Wrangler 4.151.2 starts as Node CLI despite root package pinned to 4.92.0',()=>{
 const entry=pinnedWranglerEntry();
 const result=spawnSync(process.execPath,wranglerInvocation(entry,['--version']),{encoding:'utf8',timeout:30000,shell:false,windowsHide:true,env:{...process.env,WRANGLER_SEND_METRICS:'false',WRANGLER_WRITE_LOGS:'false'}});
 assert.equal(requireProcessSuccess(result,'runtime-version').trim(),WRANGLER_VERSION);
 const lock=JSON.parse(readFileSync('tooling/package-lock.json','utf8'));assert.equal(lock.packages['node_modules/wrangler'].version,WRANGLER_VERSION);
});
test('real Node stdout-only failure is captured and redacted rather than lost',()=>{
 const r=spawnSync(process.execPath,['-e',"console.log(JSON.stringify({success:false,status:401,errors:[{code:9109,message:'synthetic-secret'}]}));process.exitCode=1"],{encoding:'utf8',shell:false,timeout:5000});
 assert.equal(r.stderr,'');assert.throws(()=>requireProcessSuccess(r,'schema-before'),e=>e.diagnostic.apiCodes[0]===9109&&!JSON.stringify(e.diagnostic).includes('synthetic-secret'));
});
test('Windows DPAPI roundtrip verifies synthetic SQL and isolated restore', {skip:process.platform!=='win32'},async()=>{
 const {restoreExport}=await import('../scripts/remote-backup-runtime.mjs');
 const protect="$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Convert]::FromBase64String([Console]::In.ReadToEnd()),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser))";
 for(const sql of [Buffer.alloc(0),Buffer.from("CREATE TABLE quotes(id TEXT);INSERT INTO quotes VALUES('synthetic');")]){
  const execute=(command,input)=>requireProcessSuccess(spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{input,encoding:'utf8',shell:false,windowsHide:true,timeout:30000,maxBuffer:1000000}),'dpapi-ci');
  const encrypted=execute(protect,sql.toString('base64')).trim();assert.ok(encrypted.length>32);
  const decrypted=Buffer.from(execute(protect.replace('::Protect(','::Unprotect('),encrypted).trim(),'base64');assert.deepEqual(decrypted,sql);
  const dir=mkdtempSync(join(tmpdir(),'dpapi-synthetic-'));try{
   const schema=sql.length?[{type:'table',name:'quotes',tbl_name:'quotes',sql:'CREATE TABLE quotes(id TEXT)'}]:[];
   assert.deepEqual(restoreExport(decrypted,schema,join(dir,'restore.sqlite')).counts,sql.length?{quotes:1}:{});
  }finally{rmSync(dir,{recursive:true,force:true});}
 }
});

test('every remote continuation uses the pinned resolver, including legacy completion',()=>{
 for(const name of ['remote-test-ops.mjs','run-daily-engine-test.mjs','complete-remote-test.mjs']){
  const script=readFileSync(new URL('../scripts/'+name,import.meta.url),'utf8');
  assert.ok(script.includes('ensurePinnedWrangler()'),name);
  assert.ok(!/wranglerInvocation\(npmEntry\(/.test(script),name);
  assert.ok(script.includes('shell:false'),name);
 }
});
