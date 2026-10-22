// No D1, SQL, migrations, Wrangler, authentication or network calls in these tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,cpSync,symlinkSync,readdirSync,existsSync,chmodSync,renameSync,rmSync} from 'node:fs';
import {resolve,join,delimiter} from 'node:path';
import {createHash} from 'node:crypto';
import ts from 'typescript';
import {checkDeploymentPlanConfig,TARGET} from '../scripts/deployment-plan-policy.mjs';
import {inspectGit,parseArguments,preparePlan} from '../scripts/prepare-test-deployment.mjs';
const service=resolve(import.meta.dirname,'..'),repository=resolve(service,'..');
const config=ts.parseConfigFileTextToJson('wrangler.jsonc',readFileSync(join(service,'wrangler.jsonc'),'utf8')).config;
const hash=data=>createHash('sha256').update(data).digest('hex');

function git(root,args) {
  return execFileSync('git',['-c','core.fsmonitor=false','-c','commit.gpgsign=false',...args],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']});
}

for(const [name,change] of [
  ['wrong account',c=>c.env.test.account_id='0'.repeat(32)],
  ['missing explicit account',c=>delete c.env.test.account_id],
  ['wrong worker',c=>c.env.test.name='premium-source'],
  ['wrong D1 name',c=>c.env.test.d1_databases[0].database_name='production'],
  ['wrong UUID',c=>c.env.test.d1_databases[0].database_id='00000000-0000-0000-0000-000000000001'],
  ['wrong binding',c=>c.env.test.d1_databases[0].binding='DB'],
  ['extra DB',c=>c.env.test.d1_databases.push({...c.env.test.d1_databases[0]})],
  ['remote dev binding',c=>c.env.test.d1_databases[0].remote=true],
  ['Cron',c=>c.env.test.triggers.crons=['0 8 * * *']],
  ['missing explicit Cron',c=>delete c.env.test.triggers],
  ['root Cron',c=>c.triggers={crons:['0 8 * * *']}],
  ['workers_dev',c=>c.env.test.workers_dev=true],
  ['preview URL',c=>c.env.test.preview_urls=true],
  ['route',c=>c.env.test.routes=[{pattern:'example.com/*'}]],
  ['empty routes still unauthorized',c=>c.env.test.routes=[]],
  ['custom domain',c=>c.env.test.routes=[{pattern:'example.com',custom_domain:true}]],
  ['root route',c=>c.route='example.com/*'],
  ['domain alias',c=>c.env.test.custom_domains=['example.com']],
  ['root build hook',c=>c.build={command:'do-not-run'}],
  ['test build hook',c=>c.env.test.build={command:'do-not-run'}],
  ['assets',c=>c.assets={directory:'public'}],
  ['queue',c=>c.env.test.queues={producers:[]}],
  ['unsafe binding',c=>c.env.test.unsafe={bindings:[]}],
  ['extra environment',c=>c.env.production={}],
  ['root account injection',c=>c.account_id=TARGET.accountId],
  ['unexpected vars',c=>c.env.test.vars.UNAUTHORIZED_OPTION='blocked'],
  ['changed entry',c=>c.main='other.ts'],
]) test(`offline allowlist rejects ${name}`,()=>{
  const mutated=structuredClone(config);change(mutated);
  assert.throws(()=>checkDeploymentPlanConfig(mutated,'test'));
});
for(const scope of ['root','test'])for(const flag of ['SERVICE_ENABLED','ALLOW_FIXTURES','ALLOW_OFFICIAL_FETCH']) {
  test(`${scope} ${flag}=1 rejected`,()=>{
    const mutated=structuredClone(config);(scope==='root'?mutated:mutated.env.test).vars[flag]='1';
    assert.throws(()=>checkDeploymentPlanConfig(mutated,'test'),/FEATURE_FLAGS/);
  });
}
for(const env of [undefined,'','default','production','TEST'])test(`environment ${String(env)} cannot select default`,()=>assert.throws(()=>checkDeploymentPlanConfig(config,env),/EXPLICIT_TEST_ENV/));

test('explicit CLI arguments only; no deployment/secret/output override flags',()=>{
  assert.equal(parseArguments(['--env','test']),'test');
  for(const args of [[],['--env','production'],['--env=test'],['--env','test','--deploy'],['--env','test','--token','forbidden'],['--env','test','--allow-dirty']])assert.throws(()=>parseArguments(args));
  assert.deepEqual(checkDeploymentPlanConfig(config,'test').deploymentReady,false);
});

test('Linux Node and PowerShell entry points use the same offline-only planner; clean Git required',async t=>{
  // A real local clone (not a mocked Git status) retains the actual baseline ancestry.
  // The source repo is never committed/reset by this test. Everything is in .local.
  mkdirSync(join(service,'.local'),{recursive:true});
  const temp=mkdtempSync(join(service,'.local','plan-tests-')),root=join(temp,'repo');
  execFileSync('git',['clone','--quiet','--local','--no-hardlinks','--branch',TARGET.branch,repository,root],{stdio:'pipe'});
  const localService=join(root,'market-data-service');
  for(const name of ['deployment-plan-policy.mjs','prepare-test-deployment.mjs','prepare-test-deployment.ps1'])cpSync(join(service,'scripts',name),join(localService,'scripts',name));
  symlinkSync(realDependencies(),join(root,'node_modules'),process.platform==='win32'?'junction':'dir');
  git(root,['add','market-data-service/scripts']);
  git(root,['-c','user.name=Local Plan Test','-c','user.email=offline-test@example.invalid','commit','--quiet','--allow-empty','-m','Local-only planner fixture']);
  const baselineConfig=readFileSync(join(localService,'wrangler.jsonc'),'utf8');
  let builds=0;
  const realPlan=await preparePlan({service:localService,environment:'test'});
  assert.equal(realPlan.plan.deploymentReady,false);assert.equal(realPlan.plan.offlineReady,true);
  assert.ok(realPlan.plan.migrations.every(m=>m.status==='not run'&&m.sha256.length===64));
  assert.deepEqual(realPlan.plan.remoteActions,[]);assert.equal(realPlan.plan.git.clean,true);
  assert.equal(hash(readFileSync(join(realPlan.directory,'worker.mjs'))),realPlan.plan.bundle.sha256);
  assert.equal(hash(readFileSync(join(realPlan.directory,'MANUAL-CHECKLIST.md'))),realPlan.plan.checklistSha256);
  assert.equal(hash(baselineConfig),realPlan.plan.configurationSha256);
  assert.equal(inspectGit(root).clean,true,'ignored artifacts must not dirty Git');
  const denyBundle=async()=>{builds++;throw Error('MUST_NOT_BUILD');};
  const readme=join(root,'README.md'),original=readFileSync(readme);
  writeFileSync(readme,'unexpected tracked change');
  await assert.rejects(preparePlan({service:localService,environment:'test',bundle:denyBundle}),/GIT_WORKTREE_NOT_CLEAN/);
  git(root,['add','README.md']);
  await assert.rejects(preparePlan({service:localService,environment:'test',bundle:denyBundle}),/GIT_WORKTREE_NOT_CLEAN/);
  writeFileSync(readme,original);git(root,['add','README.md']);
  const untracked=join(localService,'unexpected-source.ts');writeFileSync(untracked,'export default 1');
  await assert.rejects(preparePlan({service:localService,environment:'test',bundle:denyBundle}),/GIT_WORKTREE_NOT_CLEAN/);
  git(root,['add','market-data-service/unexpected-source.ts']);
  git(root,['-c','user.name=Local Plan Test','-c','user.email=offline-test@example.invalid','commit','--quiet','-m','Local test tracked addition']);
  git(root,['checkout','--quiet','-b','wrong-branch']);
  await assert.rejects(preparePlan({service:localService,environment:'test',bundle:denyBundle}),/GIT_BRANCH_MISMATCH/);
  git(root,['checkout','--quiet',TARGET.branch]);
  await assert.rejects(preparePlan({service:localService,environment:'default',bundle:denyBundle}),/EXPLICIT_TEST_ENV/);
  assert.equal(builds,0,'all failures must occur before any bundle/action');

  // A committed invalid config also fails before the bundler; dirty Git is not
  // being used to hide failure of the independent configuration allowlist.
  const invalid=structuredClone(config);invalid.env.test.routes=[{pattern:'example.com',custom_domain:true}];
  writeFileSync(join(localService,'wrangler.jsonc'),JSON.stringify(invalid));git(root,['add','market-data-service/wrangler.jsonc']);
  git(root,['-c','user.name=Local Plan Test','-c','user.email=offline-test@example.invalid','commit','--quiet','-m','Local test invalid config']);
  await assert.rejects(preparePlan({service:localService,environment:'test',bundle:denyBundle}),/UNAUTHORIZED_TEST_OPTION/);
  assert.equal(builds,0);
  writeFileSync(join(localService,'wrangler.jsonc'),baselineConfig);git(root,['add','market-data-service/wrangler.jsonc']);
  git(root,['-c','user.name=Local Plan Test','-c','user.email=offline-test@example.invalid','commit','--quiet','-m','Restore local test configuration']);

  const previousHead=inspectGit(root).head;
  await assert.rejects(preparePlan({service:localService,environment:'test',bundle:async()=>{
    git(root,['-c','user.name=Local Plan Test','-c','user.email=offline-test@example.invalid','commit','--quiet','--allow-empty','-m','Simulate changed HEAD during bundle']);
    return {outputFiles:[{contents:Buffer.from('export default {}')}]};
  }}),/INPUT_CHANGED_DURING_PLAN/);
  assert.notEqual(inspectGit(root).head,previousHead);

  // Use a preload that throws on any HTTP(S)/fetch attempt; no Cloudflare/OAuth
  // client is imported. Also poison Wrangler on PATH with a marker executable.
  const guard=join(temp,'deny-network.mjs'),bin=join(temp,'bin'),marker=join(temp,'remote-action-attempted');mkdirSync(bin);
  writeFileSync(guard,"import http from 'node:http';import https from 'node:https';globalThis.fetch=()=>{throw Error('NETWORK_FORBIDDEN')};for(const m of [http,https])for(const k of ['request','get'])m[k]=()=>{throw Error('NETWORK_FORBIDDEN')};\n");
  writeFileSync(join(bin,'wrangler'),"#!/bin/sh\nprintf blocked > \"$WRANGLER_TEST_MARKER\"\nexit 93\n");chmodSync(join(bin,'wrangler'),0o700);
  writeFileSync(join(bin,'wrangler.cmd'),'@echo blocked>"%WRANGLER_TEST_MARKER%"\r\n@exit /b 93\r\n');
  const childEnv={PATH:bin+delimiter+process.env.PATH,
    ...(process.env.SystemRoot?{SystemRoot:process.env.SystemRoot}:{}),
    ...(process.env.TEMP?{TEMP:process.env.TEMP}:{}),
    XDG_CACHE_HOME:join(temp,'pwsh-cache'),XDG_CONFIG_HOME:join(temp,'pwsh-config'),XDG_DATA_HOME:join(temp,'pwsh-data'),
    POWERSHELL_TELEMETRY_OPTOUT:'1',WRANGLER_TEST_MARKER:marker,
    NODE_OPTIONS:'--import "'+guard.replaceAll('\\','/')+'"'};
  const localScript=join(localService,'scripts/prepare-test-deployment.mjs');
  const blocked=spawnSync(process.execPath,['--import',guard,localScript,'--env','production'],{cwd:root,encoding:'utf8',env:childEnv});
  assert.equal(blocked.status,2);assert.match(blocked.stderr,/USAGE_EXPLICIT_ENV_TEST_REQUIRED/);
  const ok=spawnSync(process.execPath,['--import',guard,localScript,'--env','test'],{cwd:root,encoding:'utf8',env:childEnv});
  assert.equal(ok.status,0,ok.stderr);assert.equal(JSON.parse(ok.stdout).deploymentReady,false);
  assert.equal(existsSync(marker),false);

  // An actual PowerShell host may be provided to CI; never substitute a shell mock.
  const pwsh=process.env.PWSH_TEST_EXECUTABLE||'pwsh';
  const available=spawnSync(pwsh,['-NoLogo','-NoProfile','-Command','$PSVersionTable.PSVersion.ToString()'],{encoding:'utf8',env:childEnv});
  if(available.status!==0) {t.diagnostic('PowerShell execution not available; native Windows not verified');return;}
  const ps=join(localService,'scripts/prepare-test-deployment.ps1');
  const run=spawnSync(pwsh,['-NoLogo','-NoProfile','-NonInteractive','-File',ps,'-Environment','test'],{cwd:root,encoding:'utf8',env:childEnv});
  assert.equal(run.status,0,run.stderr);assert.equal(JSON.parse(run.stdout.trim()).deploymentReady,false);
  const denied=spawnSync(pwsh,['-NoLogo','-NoProfile','-NonInteractive','-File',ps,'-Environment','production'],{cwd:root,encoding:'utf8',env:childEnv});
  assert.notEqual(denied.status,0);
  const missing=spawnSync(pwsh,['-NoLogo','-NoProfile','-NonInteractive','-File',ps],{cwd:root,encoding:'utf8',env:childEnv});
  assert.notEqual(missing.status,0);assert.equal(existsSync(marker),false);
  t.diagnostic(`Actual PowerShell ${available.stdout.trim()} ran on ${process.platform}; Windows-native host is a separate verification`);
  const plans=join(localService,'.local','deployment-plans'),saved=plans+'-saved',outside=join(temp,'outside');
  mkdirSync(outside);renameSync(plans,saved);symlinkSync(outside,plans,process.platform==='win32'?'junction':'dir');
  try {
    await assert.rejects(preparePlan({service:localService,environment:'test'}),/UNSAFE_LOCAL_OUTPUT/);
    assert.deepEqual(readdirSync(outside),[],'symlink must be rejected before creating output outside the Git root');
  } finally {rmSync(plans);renameSync(saved,plans);}

});
function realDependencies() {return resolve(service,'../node_modules');}

test('PowerShell wrapper has no auth/deploy commands or execution-policy bypass; Bash guard unchanged',()=>{
  const wrapper=readFileSync(join(service,'scripts/prepare-test-deployment.ps1'),'utf8');
  assert.match(wrapper,/ValidateSet\('test'\)/);assert.match(wrapper,/& \$Node \$Script --env \$Environment/);
  assert.doesNotMatch(wrapper,/Invoke-WebRequest|Invoke-RestMethod|Set-ExecutionPolicy|wrangler\s+deploy|wrangler\s+secret|wrangler\s+login/i);
  const original=git(repository,['show',TARGET.baseline+':market-data-service/scripts/wrangler-local.sh']);
  assert.equal(readFileSync(join(service,'scripts/wrangler-local.sh'),'utf8'),original);
});
