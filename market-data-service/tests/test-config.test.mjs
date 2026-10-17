// Phase 2A checks: no D1 instances, SQL/migrations, servers, provider fetches or Secrets.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {readConfigs,checkPolicy,requireValidTarget} from '../scripts/check-test-config.mjs';
import {checkPreflight} from '../scripts/preflight-test.mjs';
const configs=await readConfigs(),report=checkPolicy(configs);
test('deployment preflight blocks missing/inherited accounts and never infers ownership or name availability',()=>{
  const raw={env:{test:{}}},initial=checkPreflight(configs,raw);
  assert.equal(initial.accountExplicitlyPinned,false);assert.equal(initial.deploymentReady,false);
  assert.equal(initial.offlineReady,false);
  assert.ok(initial.blockedReasons.includes('INDEPENDENT_TEST_ACCOUNT_ID_NOT_PINNED'));
  const inherited=structuredClone(configs);inherited.test.account_id='1'.repeat(32);
  assert.equal(checkPreflight(inherited,{account_id:'1'.repeat(32),env:{test:{}}}).accountExplicitlyPinned,false);
  const pinned=checkPreflight(inherited,{env:{test:{account_id:'1'.repeat(32)}}});
  assert.equal(pinned.accountExplicitlyPinned,true);assert.equal(pinned.deploymentReady,false);
  assert.equal(pinned.workerNameAvailability,'not verified');assert.equal(pinned.accountOwnership,'not verified');
  assert.equal(pinned.offlineReady,false);assert.ok(pinned.offlineBlockedReasons.includes('TEST_ACCOUNT_ID_MISMATCH'));
});
test('owner-confirmed account is pinned ONLY in test; offline success is not API verification or deploy authorization',()=>{
  assert.equal(configs.test.account_id,'f3daff96c8ef17ca3dc70c3ef051546e');
  assert.equal(configs.local.account_id,undefined);
  const result=checkPreflight(configs,{env:{test:{account_id:configs.test.account_id}}});
  assert.equal(result.offlineReady,true);assert.equal(result.offlinePreflight,'pass');
  assert.deepEqual(result.offlineBlockedReasons,[]);assert.equal(result.accountMatchesOwnerReport,true);
  for(const key of ['accountOwnership','d1Ownership','workerNameAvailability'])assert.equal(result[key],'owner-reported');
  assert.equal(result.remoteApiVerification,'not performed');assert.equal(result.deploymentReady,false);
  assert.ok(result.deploymentBlockedReasons.includes('DEPLOYMENT_NOT_AUTHORIZED'));
});
test('preflight rejects a different D1 and implicit build hooks that could chain operations',()=>{
  const wrong=structuredClone(configs);wrong.test.d1_databases[0].database_id='12345678-1234-4567-8901-123456789abc';
  assert.throws(()=>checkPreflight(wrong,{env:{test:{}}}),/TARGET_MISMATCH/);
  assert.throws(()=>checkPreflight(configs,{build:{command:'unreviewed hook'},env:{test:{}}}),/IMPLICIT_BUILD_HOOK/);
});
test('Wrangler resolves a separate test environment and explicit MARKET_DB binding',()=>{
  assert.equal(report.wranglerSchema,'pass');assert.equal(report.binding,'MARKET_DB');
  assert.equal(configs.test.d1_databases[0].database_name,'stock-lens-market-test');
  assert.notEqual(configs.local.d1_databases[0].database_id,report.databaseId);
  assert.equal(configs.test.d1_databases[0].remote,false);
});
test('owner ID is preserved verbatim, never padded; invalid UUID blocks readiness',()=>{
  assert.equal(report.databaseId,'bdcfcca3-b13e-4fd4-95aa-62d370a53565');
  assert.equal(report.idFormatValid,true);assert.doesNotThrow(()=>requireValidTarget(report));
  const invalid=structuredClone(configs);invalid.test.d1_databases[0].database_id='bdfcca3-b13e-4fd4-95aa-62d370a53565';
  assert.throws(()=>requireValidTarget(checkPolicy(invalid)),/INVALID_UUID/);
  // Synthetic format-only case, NOT a claimed real Cloudflare database.
  const copy=structuredClone(configs);copy.test.d1_databases[0].database_id='12345678-1234-4567-8901-123456789abc';
  assert.equal(checkPolicy(copy).idFormatValid,true);
});
test('test service, external fetch, fixtures, Cron and public routes stay disabled',()=>{
  assert.equal(report.cron,'disabled');assert.equal(report.service,'disabled');
  for(const change of [c=>c.test.vars.SERVICE_ENABLED='1',c=>c.test.triggers={crons:['0 8 * * *']},c=>c.test.workers_dev=true]){
    const copy=structuredClone(configs);change(copy);assert.throws(()=>checkPolicy(copy));
  }
});
test('test migration/dev and every remote flag are rejected before Wrangler starts',()=>{
  for(const args of [
    ['d1','migrations','apply','MARKET_DB','--local','--env','test'],
    ['d1','execute','MARKET_DB','--local','--env=test'],
    ['dev','--local','-e','test'],['d1','execute','MARKET_DB','--remote'],
    ['d1','execute','MARKET_DB','--remote=true','--env=test'],['deploy'],
  ]){
    const result=spawnSync('bash',['scripts/wrangler-local.sh',...args],{encoding:'utf8'});
    assert.equal(result.status,64);assert.match(result.stderr,/TEST_ENV_CONFIG_ONLY|LOCAL_ONLY|DRY_RUN_ONLY/);
  }
});
test('test dry-build uses an offline bundler, and does not execute deploy/migrations',()=>{
  const script=readFileSync('scripts/build-test-local.mjs','utf8');
  assert.match(script,/import \{build\} from 'esbuild'/);assert.doesNotMatch(script,/spawn|execFile|\.deploy\(|\.migrations/);
});
test('bundled Worker refuses Writer and Reader before ANY database access',async()=>{
  const artifact=await build({entryPoints:['src/index.ts'],bundle:true,format:'esm',platform:'browser',target:'es2022',write:false,tsconfig:'tsconfig.json'});
  const worker=(await import('data:text/javascript;base64,'+Buffer.from(artifact.outputFiles[0].contents).toString('base64'))).default;let touched=false;
  const env={...configs.test.vars,MARKET_DB:new Proxy({},{get(){touched=true;throw Error('D1_MUST_NOT_BE_ACCESSED');}})};
  for(const path of ['/admin/jobs','/v1/snapshot']) {
    const response=await worker.fetch(new Request('https://test.invalid'+path,{method:path.startsWith('/admin')?'POST':'GET'}),env);
    assert.equal(response.status,503);assert.equal((await response.json()).error,'SERVICE_DISABLED');
  }
  assert.equal(touched,false);
});
