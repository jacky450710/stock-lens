// Phase 2A checks: no D1 instances, SQL/migrations, servers, provider fetches or Secrets.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {readConfigs,checkPolicy,requireValidTarget} from '../scripts/check-test-config.mjs';
const configs=await readConfigs(),report=checkPolicy(configs);
test('Wrangler resolves a separate test environment and explicit MARKET_DB binding',()=>{
  assert.equal(report.wranglerSchema,'pass');assert.equal(report.binding,'MARKET_DB');
  assert.equal(configs.test.d1_databases[0].database_name,'stock-lens-market-test');
  assert.notEqual(configs.local.d1_databases[0].database_id,report.databaseId);
  assert.equal(configs.test.d1_databases[0].remote,false);
});
test('owner ID is preserved verbatim, never padded; invalid UUID blocks readiness',()=>{
  assert.equal(report.databaseId,configs.test.d1_databases[0].database_id);
  if(report.idFormatValid)assert.doesNotThrow(()=>requireValidTarget(report));
  else assert.throws(()=>requireValidTarget(report),/INVALID_UUID/);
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
