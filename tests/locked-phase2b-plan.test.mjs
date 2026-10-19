import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import {loadTS} from './load-ts.mjs';
const m=await loadTS('planning/premium-locked-phase2b.ts');
const fresh=()=>structuredClone(m.ISOLATED_LOCKED_PLAN);
const check=(edit,reason)=>{const p=fresh();edit(p);const r=m.inspectIsolatedPlan(p);assert.equal(r.offlinePlanValid,false);assert.ok(r.errors.includes(reason));assert.equal(r.deploymentReady,false);};
test('offline template is isolated, target not invented, every external operation disabled',()=>{
 const r=m.inspectIsolatedPlan(fresh());assert.equal(r.offlinePlanValid,true);assert.equal(m.ISOLATED_LOCKED_PLAN.targetSiteId,null);assert.equal(r.phase2CEligible,false);assert.equal(r.deploymentReady,false);assert.equal(r.productionMembershipReuse,'unverified');
});
test('input booleans cannot claim platform authorization or deployment readiness',()=>{
 const p=fresh();p.deploymentReady=true;p.phase2CEligible=true;p.platformVerified=true;
 const r=m.inspectIsolatedPlan(p);assert.equal(r.phase2CEligible,false);assert.equal(r.deploymentReady,false);assert.ok(r.platformChecksRequired.includes('SITES_PUBLISH_PERMISSION'));
});
test('all existing production targets, wrong source, baseline and mode are rejected',()=>{
 for(const id of Object.values(m.EXISTING_SITES))check(p=>p.targetSiteId=id,'EXISTING_SITE_FORBIDDEN');
 for(const mode of [undefined,'','LOCKED','locked ','unlocked'])check(p=>p.mode=mode,'LOCKED_IDENTITY_REQUIRED');
 check(p=>p.baseCommit='wrong','BASELINE_MISMATCH');check(p=>p.network.sourceSiteId='different-source','SOURCE_IDENTITY_MISMATCH');
});
test('production storage, credentials, egress, sharing and background work remain blocked',()=>{
 check(p=>p.audience='public','PRIVATE_AUDIENCE_REQUIRED');
 check(p=>p.membership.productionReuse=true,'PRODUCTION_MEMBERSHIP_FORBIDDEN');
 check(p=>p.storage.productionDatabaseShared=true,'ISOLATED_STORAGE_REQUIRED');
 for(const key of ['productionSourceEnabled','providerFetchEnabled'])check(p=>p.network[key]=true,'PRODUCTION_EGRESS_FORBIDDEN');
 check(p=>p.network.authorizedClientSiteIds=['fixture-client'],'SOURCE_GRANT_NOT_AUTHORIZED');
 for(const key of ['writer','cron','sync','remoteMigration'])check(p=>p.operations[key]=true,'REMOTE_OPERATIONS_FORBIDDEN');
 for(const key of ['hostOnly','secure','httpOnly'])check(p=>p.session[key]=false,'HOST_ONLY_SECURE_SESSION_REQUIRED');
 check(p=>p.session.sameSite='None','HOST_ONLY_SECURE_SESSION_REQUIRED');check(p=>p.session.browserCrossOriginRpc=true,'SAME_ORIGIN_BFF_REQUIRED');
});
test('untrusted plans cannot leak arbitrary secret-looking input through error output',()=>{
 const p=fresh();p.mode='SYNTHETIC_SENTINEL_NOT_A_KEY';p.secret='SYNTHETIC_SENTINEL_NOT_A_KEY';
 assert.ok(!JSON.stringify(m.inspectIsolatedPlan(p)).includes('SYNTHETIC_SENTINEL_NOT_A_KEY'));
 assert.equal(m.inspectIsolatedPlan(null).offlinePlanValid,false);
});
test('proposed Source grants are exact, read-scoped, disabled and reject existing sites',()=>{
 // Fictional non-platform identifier: contract test only, never deployed.
 const g=m.proposeExactSourceReaderGrant('fixture-new-client','fixture-new-client');
 assert.equal(g.enabled,false);assert.equal(g.status,'proposal-only');assert.ok(g.forbiddenScopes.includes('membership'));assert.ok(g.forbiddenScopes.includes('writer'));
 for(const id of Object.values(m.EXISTING_SITES))assert.throws(()=>m.proposeExactSourceReaderGrant(id,id),/EXACT_NEW_CLIENT_ID_REQUIRED/);
 assert.throws(()=>m.proposeExactSourceReaderGrant('fixture-new-client','fixture-other-client'),/EXACT_NEW_CLIENT_ID_REQUIRED/);
});
test('planning module is not wired into production Worker, API or build paths',()=>{
 for(const file of ['worker/index.ts','vite.config.ts','lib/site-mode.ts','lib/locked-request-access.ts'])assert.doesNotMatch(readFileSync(file,'utf8'),/planning\/premium-locked-phase2b/);
});
