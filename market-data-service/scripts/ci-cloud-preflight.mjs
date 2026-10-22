// No remote mutation, backups, secret inspection, OAuth or retries.
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {pinnedWranglerEntry,wranglerInvocation,requireProcessSuccess,parseReadonlyQuery,WRANGLER_VERSION} from './remote-backup-runtime.mjs';
export function checkApprovalContract(context,environment){
 if(context.event!=='workflow_dispatch'||context.repository!=='jacky450710/stock-lens'||context.ref!=='refs/heads/feature/market-daily-engine-acceptance')throw Error('CI_CONTEXT_REFUSED');
 const rules=environment?.protection_rules;
 if(environment?.deployment_branch_policy?.custom_branch_policies!==true||environment?.deployment_branch_policy?.protected_branches!==false)throw Error('EXACT_DEPLOYMENT_BRANCH_POLICY_REQUIRED');
 if(environment?.name!=='market-test'||!Array.isArray(rules)||!rules.some(r=>r.type==='required_reviewers'&&r.prevent_self_review===true&&r.reviewers?.length>0))throw Error('PROTECTED_ENVIRONMENT_REVIEW_REQUIRED');
 // GitHub's official Environment GET schema does not expose can_admins_bypass.
 // Verify an actual independent approval inside the protected job instead.
 if(environment.can_admins_bypass===true)throw Error('ENVIRONMENT_ADMIN_BYPASS_MUST_BE_DISABLED');
 return {approvalContract:'pass',deploymentReady:false,remoteWrite:'not run'};
}
export function checkIndependentReview(context,environment,reviews){
 checkApprovalContract(context,environment);
 if(!Number.isSafeInteger(environment.id)||!context.actor||!Array.isArray(reviews)||!reviews.some(r=>r.state==='approved'&&r.user?.login&&r.user.login!==context.actor&&r.environments?.some(e=>e.id===environment.id)))throw Error('INDEPENDENT_ENVIRONMENT_APPROVAL_REQUIRED');
 return {review:'verified',deploymentReady:false};
}
export async function run(argv){
 const context={event:process.env.GITHUB_EVENT_NAME,repository:process.env.GITHUB_REPOSITORY,ref:process.env.GITHUB_REF,actor:process.env.GITHUB_ACTOR};
 if(['--check-approval','--verify-review'].includes(argv.join(' '))){
  if(context.event!=='workflow_dispatch'||context.repository!=='jacky450710/stock-lens'||context.ref!=='refs/heads/feature/market-daily-engine-acceptance')throw Error('CI_CONTEXT_REFUSED');
  const response=await fetch('https://api.github.com/repos/jacky450710/stock-lens/environments/market-test',{headers:{Authorization:'Bearer '+process.env.GH_TOKEN,Accept:'application/vnd.github+json'},redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('ENVIRONMENT_POLICY_NOT_VERIFIED');
  const auth={headers:{Authorization:'Bearer '+process.env.GH_TOKEN,Accept:'application/vnd.github+json'},redirect:'error',signal:AbortSignal.timeout(15000)};
  const repo=await fetch('https://api.github.com/repos/jacky450710/stock-lens',auth);
  if(!repo.ok||(await repo.json()).private!==true)throw Error('PRIVATE_REPOSITORY_REQUIRED');
  const branches=await fetch('https://api.github.com/repos/jacky450710/stock-lens/environments/market-test/deployment-branch-policies',auth);
  if(!branches.ok)throw Error('ENVIRONMENT_BRANCH_SCOPE_UNVERIFIED');
  const b=await branches.json();if(b.total_count!==1||b.branch_policies?.[0]?.name!=='feature/market-daily-engine-acceptance'||b.branch_policies[0].type!=='branch')throw Error('EXACT_DEPLOYMENT_BRANCH_POLICY_REQUIRED');
  const environment=await response.json();
  if(argv[0]==='--verify-review'){
   if(!/^\d+$/.test(process.env.GITHUB_RUN_ID||''))throw Error('CI_RUN_ID_REQUIRED');
   const r=await fetch('https://api.github.com/repos/jacky450710/stock-lens/actions/runs/'+process.env.GITHUB_RUN_ID+'/approvals',{headers:{Authorization:'Bearer '+process.env.GH_TOKEN,Accept:'application/vnd.github+json'},redirect:'error',signal:AbortSignal.timeout(15000)});
   if(!r.ok)throw Error('APPROVAL_HISTORY_NOT_VERIFIED');
   console.log(JSON.stringify(checkIndependentReview(context,environment,await r.json())));
  }else console.log(JSON.stringify(checkApprovalContract(context,environment)));return;
 }
 if(argv.join(' ')!=='--env test'||process.env.GITHUB_ACTIONS!=='true'||!process.env.CLOUDFLARE_API_TOKEN)throw Error('CI_TEST_CREDENTIAL_REQUIRED');
 const {checkRemoteTest,readRemoteTest}=await import('./remote-test-policy.mjs');
 const policy=checkRemoteTest(readRemoteTest(),'test'),entry=pinnedWranglerEntry();
 const runCli=(args,stage)=>requireProcessSuccess(spawnSync(process.execPath,wranglerInvocation(entry,args),{cwd:new URL('..',import.meta.url),encoding:'utf8',shell:false,windowsHide:true,timeout:120000,maxBuffer:16000000,env:{...process.env,CLOUDFLARE_ACCOUNT_ID:policy.account,WRANGLER_SEND_METRICS:'false',WRANGLER_WRITE_LOGS:'false'}}),stage);
 if(runCli(['--version'],'runtime-version').trim()!==WRANGLER_VERSION)throw Error('PINNED_WRANGLER_VERSION_REQUIRED');
 // Names only. No member rows or backup/export signed URLs.
 const result=parseReadonlyQuery(runCli(['d1','execute','MARKET_DB','--remote','--json','--command',"SELECT COUNT(*) AS userTableCount FROM sqlite_schema WHERE type='table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*'",'--config','wrangler.remote-test.jsonc','--env','test'],'ci-schema-summary'));
 const count=result[0]?.results?.[0]?.userTableCount;
 if(result.length!==1||!Number.isSafeInteger(count)||count<0||count>32)throw Error('CI_SCHEMA_SUMMARY_INVALID');
 console.log(JSON.stringify({account:policy.account,databaseId:policy.databaseId,wranglerVersion:WRANGLER_VERSION,userTableCount:count,remoteRead:'pass',deploymentReady:false,remoteWrite:'not run',migration:'not run'}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)run(process.argv.slice(2)).catch(e=>{console.error(JSON.stringify({errorCode:e.diagnostic?'CLOUD_PREFLIGHT_FAILED':/^[A-Z_]+$/.test(e.message)?e.message:'CI_PREFLIGHT_FAILED',diagnostic:e.diagnostic??null,deploymentReady:false,remoteWrite:'not run'}));process.exitCode=1;});
