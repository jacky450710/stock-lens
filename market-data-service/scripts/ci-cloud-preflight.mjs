// No remote mutation, backups, secret inspection, OAuth or retries.
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {checkRemoteTest,readRemoteTest} from './remote-test-policy.mjs';
import {pinnedWranglerEntry,wranglerInvocation,requireProcessSuccess,parseReadonlyQuery,WRANGLER_VERSION} from './remote-backup-runtime.mjs';
export function checkApprovalContract(context,environment){
 if(context.event!=='workflow_dispatch'||context.repository!=='jacky450710/stock-lens'||context.ref!=='refs/heads/feature/market-daily-engine-acceptance')throw Error('CI_CONTEXT_REFUSED');
 const rules=environment?.protection_rules;
 if(environment?.name!=='market-test'||!Array.isArray(rules)||!rules.some(r=>r.type==='required_reviewers'&&r.prevent_self_review===true&&r.reviewers?.length>0))throw Error('PROTECTED_ENVIRONMENT_REVIEW_REQUIRED');
 if(environment.can_admins_bypass!==false)throw Error('ENVIRONMENT_ADMIN_BYPASS_MUST_BE_DISABLED');
 return {approvalContract:'pass',deploymentReady:false,remoteWrite:'not run'};
}
export async function run(argv){
 const context={event:process.env.GITHUB_EVENT_NAME,repository:process.env.GITHUB_REPOSITORY,ref:process.env.GITHUB_REF};
 if(argv.join(' ')==='--check-approval'){
  if(context.event!=='workflow_dispatch'||context.repository!=='jacky450710/stock-lens'||context.ref!=='refs/heads/feature/market-daily-engine-acceptance')throw Error('CI_CONTEXT_REFUSED');
  const response=await fetch('https://api.github.com/repos/jacky450710/stock-lens/environments/market-test',{headers:{Authorization:'Bearer '+process.env.GH_TOKEN,Accept:'application/vnd.github+json'},redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('ENVIRONMENT_POLICY_NOT_VERIFIED');
  console.log(JSON.stringify(checkApprovalContract(context,await response.json())));return;
 }
 if(argv.join(' ')!=='--env test'||process.env.GITHUB_ACTIONS!=='true'||!process.env.CLOUDFLARE_API_TOKEN)throw Error('CI_TEST_CREDENTIAL_REQUIRED');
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
