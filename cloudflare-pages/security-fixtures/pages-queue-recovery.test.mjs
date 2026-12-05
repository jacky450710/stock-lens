import assert from 'node:assert/strict';
import test from 'node:test';
import {waitForPagesGitBuild,waitForPagesRecovery} from '../recover-pages-build.mjs';

const revision='c'.repeat(40);
function build(id,stage,status,sha=revision){
 return {id,latest_stage:{name:stage,status},deployment_trigger:{metadata:{commit_hash:sha}}};
}

test('stalled Git build is eligible for a fresh upload, healthy Git build is reused',async()=>{
 const queued=build('queued-build','queued','active');
 let now=0;
 const result=await waitForPagesGitBuild({deployment:queued,revision,read:async()=>queued,
  clock:()=>now,delay:ms=>{now+=ms;},queueMs:10_000});
 assert.equal(result.reason,'git-queue-timeout');
 assert.equal(result.deployment.id,'queued-build');
 const success=build('healthy-build','deploy','success');
 const normal=await waitForPagesGitBuild({deployment:queued,revision,read:async()=>success,delay:()=>{}});
 assert.deepEqual(normal,{deployment:success,reason:null});
});

test('a deployment for another revision is never retried',async()=>{
 await assert.rejects(waitForPagesGitBuild({
  deployment:build('changed','queued','active','d'.repeat(40)),revision,read:assert.fail,
 }),/PAGES_DEPLOYMENT_REVISION_MISMATCH/);
});

test('fallback confirms only the exact canonical revision, including when Cloudflare reuses the queue ID',async()=>{
 const reused=build('original-queue','deploy','success');
 const old=build('previous-live','deploy','success','d'.repeat(40));
 const outcomes=[old,build('original-queue','queued','active'),reused];
 const result=await waitForPagesRecovery({revision,canonical:async()=>outcomes.shift(),delay:()=>{}});
 assert.equal(result.id,'original-queue');
 await assert.rejects(waitForPagesRecovery({
  revision,canonical:async()=>old,attempts:1,
 }),/PAGES_RECOVERY_CANONICAL_REVISION_NOT_CONFIRMED/);
});
