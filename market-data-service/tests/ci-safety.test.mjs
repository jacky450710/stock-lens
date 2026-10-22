import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {checkApprovalContract,run} from '../scripts/ci-cloud-preflight.mjs';
const context={event:'workflow_dispatch',repository:'jacky450710/stock-lens',ref:'refs/heads/feature/market-daily-engine-acceptance'};
const env={name:'market-test',deployment_branch_policy:{custom_branch_policies:true,protected_branches:false},can_admins_bypass:false,protection_rules:[{type:'required_reviewers',prevent_self_review:true,reviewers:[{type:'User'}]}]};
test('CI refuses PR, other repository/ref, absent reviewers, self-approval and admin bypass',()=>{
 for(const c of [{...context,event:'pull_request'},{...context,repository:'other/repo'},{...context,ref:'refs/heads/main'}])assert.throws(()=>checkApprovalContract(c,env));
 for(const e of [null,{}, {...env,protection_rules:[]},{...env,can_admins_bypass:true},{...env,protection_rules:[{...env.protection_rules[0],prevent_self_review:false}]},{...env,protection_rules:[{...env.protection_rules[0],reviewers:[]}]}])assert.throws(()=>checkApprovalContract(context,e));
 assert.equal(checkApprovalContract(context,env).deploymentReady,false);
});
test('CI cannot run mutations or default environment and offline checks receive no Cloudflare secret',async()=>{
 for(const args of [[],['deploy'],['migrate'],['--env','production']])await assert.rejects(()=>run(args));
 const checks=readFileSync('../.github/workflows/market-service-checks.yml','utf8');assert.ok(checks.includes('windows-latest'));assert.ok(checks.includes('ubuntu-latest'));assert.ok(!checks.includes('secrets.'));assert.ok(!checks.includes('pull_request_target'));
 const cloud=readFileSync('../.github/workflows/market-service-cloud-preflight.yml','utf8');assert.ok(cloud.includes('needs: approval-contract'));assert.ok(cloud.includes('cancel-in-progress: false'));assert.ok(!cloud.includes('upload-artifact@'));assert.ok(!/^\s*run:.*(?:deploy|migrations apply|secret put)/m.test(cloud));
});
