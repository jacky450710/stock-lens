import test from 'node:test';
import assert from 'node:assert/strict';
import {newRound,independentApproval,exemptionApproval,EXEMPTION,releaseAuthorization,assertRelease,requiredLiveChecks,LIVE_CHECKS,PAGES_CHECKS,protectedUpdates} from './policy.mjs';
import {credentialFindings,checkPlan} from './checks.mjs';

const head = 'a'.repeat(40), base = 'b'.repeat(40), target = 'deploy/pages';
const pr = {head:{sha:head},user:{login:'author'}};
const user = login=>({login,type:'User'});
const review = (login,state='APPROVED',commit_id=head,id=1)=>({
  id,user:user(login),state,commit_id,author_association:'COLLABORATOR',submitted_at:'2026-11-26T12:05:00Z',
});

test('the fourth round is prohibited even when the candidate has new commits',()=>{
  assert.equal(newRound(undefined),1);
  assert.equal(newRound({round:2,head}),3);
  assert.throws(()=>newRound({round:3,head}),/三輪/);
});

test('only a current substantive review by an independent collaborator counts',()=>{
  assert.equal(independentApproval(pr,[review('author')],[],head).status,'NOT VERIFIED');
  assert.equal(independentApproval(pr,[review('contributor')],['contributor'],head).status,'NOT VERIFIED');
  assert.equal(independentApproval(pr,[review('reviewer','APPROVED',base)],[],head).status,'NOT VERIFIED');
  assert.equal(independentApproval(pr,[review('reviewer'),review('peer','CHANGES_REQUESTED',base,2)],[],head).status,'FAIL');
  assert.equal(independentApproval(pr,[review('reviewer','CHANGES_REQUESTED',base),review('reviewer','APPROVED',head,2)],[],head).status,'PASS');
});

test('exemption approval only passes for this sync, scope, head and time', ({mock}) => {
  const syncPr = {head: {ref: 'candidate/main-sync'}};
  const reviewedAt = '2026-12-06T00:00:00Z';
  const now = Date.parse(reviewedAt);
  mock.method(Date, 'now', () => now);
  const exemption = {...EXEMPTION, head, reviewer: 'Gemini', reviewedAt};

  assert.deepEqual(exemptionApproval(exemption, syncPr, head, 'main'), {
    status: 'PASS',
    reviewer: 'Gemini (off-site independent review)',
    detail: 'Owner exemption exempt-main-sync-2026-12-06 (decided 2026-12-06 by jacky450710): single-owner repo; substitute is Gemini off-site review + owner /release',
    at: reviewedAt,
  });
  assert.equal(exemptionApproval(exemption, syncPr, head, 'deploy/pages'), null);
  assert.equal(exemptionApproval(exemption, {head: {ref: 'candidate/unrelated'}}, head, 'main'), null);
  assert.equal(exemptionApproval(exemption, syncPr, base, 'main'), null);

  for (const change of [
    {id: 'unknown'},
    {decidedBy: 'other'},
    {decidedAt: '2026-12-05'},
    {operation: 'other'},
    {target: 'deploy/pages'},
    {branch: 'other'},
    {reviewer: 'other'},
    {reviewedAt: 2026},
    {reviewedAt: '2026-12-06'},
    {reviewedAt: '2026-02-30T12:00:00Z'},
    {reviewedAt: new Date(now + 301_000).toISOString()},
  ]) {
    assert.equal(exemptionApproval({...exemption, ...change}, syncPr, head, 'main'), null, JSON.stringify(change));
  }
});

test('authorization attaches to the exact version, comes after review and can be revoked',()=>{
  const owner = 'owner', at = '2026-11-26T12:05:00Z', comment = (login,body,id=1,date='2026-11-26T12:10:00Z')=>({
    id,user:user(login),body,author_association:'OWNER',created_at:date,updated_at:date,
  });
  const ok = comment(owner,`/release ${head} ${target}`);
  assert.equal(releaseAuthorization([ok],owner,head,target,at).status,'PASS');
  assert.equal(releaseAuthorization([ok],owner,base,target,at).status,'NOT VERIFIED');
  assert.equal(releaseAuthorization([comment('reviewer',ok.body)],owner,head,target,at).status,'NOT VERIFIED');
  assert.equal(releaseAuthorization([comment(owner,ok.body,1,'2026-11-26T12:04:00Z')],owner,head,target,at).status,'NOT VERIFIED');
  assert.equal(releaseAuthorization([ok,comment(owner,`/hold ${head} ${target}`,2)],owner,head,target,at).status,'NOT VERIFIED');
});

test('release rejects drift, absent or changed evidence, open P1 and missing required real verification',()=>{
  const receipt = {head,base,target:'main',hashes:{build:'hash'}};
  const report = {head,base,target:'main',round:1,review:{status:'PASS'},authorization:{status:'PASS'},findings:[],
    live:Object.fromEntries(Object.keys(LIVE_CHECKS).map(id=>[id,{status:'NOT VERIFIED',required:false}])),
    checks:[{id:'build',status:'PASS',proof:{sha256:'hash'}}]};
  assert.doesNotThrow(()=>assertRelease(report,receipt));
  assert.throws(()=>assertRelease(report,{...receipt,base:head}),/不一致/);
  assert.throws(()=>assertRelease(report,{...receipt,hashes:{}}),/原始證據/);
  assert.throws(()=>assertRelease({...report,findings:[{severity:'P1',state:'OPEN'}]},receipt),/P0\/P1/);
  assert.throws(()=>assertRelease({...report,live:{member:{required:true,status:'NOT VERIFIED'}}},receipt),/必要實測/);
  assert.throws(()=>assertRelease({...report,authorization:{status:'NOT VERIFIED'}},receipt),/發布授權/);
});

test('Pages requires both exact builds and parity, independently of the optional review',()=>{
  const receipt = {head,base,target,hashes:Object.fromEntries(PAGES_CHECKS.map(id=>[id,id]))};
  const checks = PAGES_CHECKS.map(id=>({id,status:'PASS',proof:{sha256:id}}));
  const report = {head,base,target,round:1,checks,review:{status:'NOT VERIFIED'},
    live:{market:{status:'NOT VERIFIED',required:true}}};
  assert.doesNotThrow(()=>assertRelease(report,receipt));
  assert.throws(()=>assertRelease(report,{...receipt,base:head}),/不一致/);
  assert.throws(()=>assertRelease({...report,checks:checks.slice(0,2)},receipt),/dual-site-parity/);
  assert.throws(()=>assertRelease(report,{...receipt,hashes:{...receipt.hashes,'build-locked':'other'}}),/build-locked/);
});

test('filtering protects both production and main while allowing candidate refs',()=>{
  const refs = [
    `refs/heads/candidate/qa ${head} refs/heads/candidate/qa ${'0'.repeat(40)}`,
    `HEAD ${head} refs/heads/deploy/pages ${base}`,
    `(delete) ${'0'.repeat(40)} refs/heads/main ${base}`,
  ].join('\n');
  assert.deepEqual(protectedUpdates(refs).map(update=>update.target),['deploy/pages','main']);
});

test('changed product code activates the matching check scope and secret diff reports locations only',()=>{
  assert.equal(requiredLiveChecks(['nas-collector/minute_batch.py']).database,true);
  assert.equal(requiredLiveChecks(['web/locked/lib/membership.ts']).member,true);
  assert.equal(requiredLiveChecks(['AGENTS.md']).market,false);
  assert(checkPlan(['web/source/lib/analysis.ts']).some(check=>check.id==='build-locked'));
  const delimiter = ['-----BEGIN','PRIVATE KEY-----'].join(' ');
  assert.deepEqual(credentialFindings(`+++ b/settings.ts\n@@ -0,0 +3 @@\n+${delimiter}`,['cloudflare-pages/deploy.env']),
    ['cloudflare-pages/deploy.env','settings.ts:3']);
});
