// Offline inspection only: no Sites/Cloudflare calls, credentials or deployment.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const plan=JSON.parse(read('deployment/premium-locked-v2.json'));
const hosting=JSON.parse(read('.openai/hosting.json'));
assert.equal(hosting.project_id,null,'Unregistered V2 must not target any existing Site');
assert.deepEqual(hosting,{d1:'DB',r2:null,project_id:null});
assert.equal(plan.targetSiteId,null);assert.equal(plan.audience,'owner-private');
assert.equal(plan.buildIdentity,'premium-locked-v2');
assert.equal(plan.runtime.STOCK_LENS_MODE,'locked');
assert.equal(plan.copyExistingSecrets,false);
for(const key of ['writer','cron','sync','deploymentReady'])assert.equal(plan[key],false);
assert.equal(plan.marketAccess,'blocked-in-code');
assert.match(read('lib/deployment-identity.ts'),/DEPLOYMENT_IDENTITY = 'premium-locked-v2' as const/);
assert.doesNotMatch(read('worker/index.ts'),/runUpdateStep|ctx\.waitUntil\(|refreshStockNews|refreshRevenueHistory|etfJobResponse/);
console.log(JSON.stringify({offlineChecks:'pass',targetSiteId:null,databaseIsolation:'not-platform-verified',deploymentReady:false,remoteOperations:'not run'}));
