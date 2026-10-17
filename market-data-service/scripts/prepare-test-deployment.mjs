// Local plan only. No Wrangler, network client, auth SDK, .env or token access.
import {execFileSync} from 'node:child_process';
import {readFileSync,mkdirSync,lstatSync,realpathSync,openSync,writeFileSync,closeSync,constants} from 'node:fs';
import {resolve,join,relative,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import ts from 'typescript';
import {build} from 'esbuild';
import {checkDeploymentPlanConfig,TARGET} from './deployment-plan-policy.mjs';
const hash=data=>createHash('sha256').update(data).digest('hex');
const fail=code=>{throw Error(code);};
export function parseArguments(args) {
  if(args.length!==2||args[0]!=='--env'||args[1]!=='test')fail('USAGE_EXPLICIT_ENV_TEST_REQUIRED');
  return 'test';
}
function git(root,args) {
  // Disable filesystem monitor hooks, pager and optional index writes. These are
  // local inspection commands only; no fetch/push/login/config mutation here.
  try {return execFileSync('git',['--no-pager','--no-optional-locks','-c','core.fsmonitor=false','-c','protocol.allow=never',...args],{
    cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:4*1024*1024,
    env:{PATH:process.env.PATH,...(process.env.SystemRoot?{SystemRoot:process.env.SystemRoot}:{}),
      ...(process.env.TEMP?{TEMP:process.env.TEMP}:{}),
      GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',
      GIT_TERMINAL_PROMPT:'0',GIT_NO_LAZY_FETCH:'1'},
  });} catch {fail('LOCAL_GIT_INSPECTION_FAILED');}
}
export function inspectGit(root) {
  if(realpathSync(git(root,['rev-parse','--show-toplevel']).trim())!==realpathSync(root))fail('GIT_ROOT_MISMATCH');
  if(git(root,['branch','--show-current']).trim()!==TARGET.branch)fail('GIT_BRANCH_MISMATCH');
  git(root,['merge-base','--is-ancestor',TARGET.baseline,'HEAD']);
  const status=git(root,['status','--porcelain=v1','-z','--untracked-files=all']);
  // Do not print paths/diffs that could contain sensitive content. No dirty-file
  // override or "allow changed paths" switch exists. Ignored artifacts are OK.
  if(status.length)fail('GIT_WORKTREE_NOT_CLEAN');
  return {head:git(root,['rev-parse','HEAD']).trim(),branch:TARGET.branch,clean:true,baseline:TARGET.baseline};
}
function privateDirectory(path,root,create=true) {
  const rel=relative(realpathSync(root),resolve(path));
  if(rel==='..'||rel.startsWith('..'+sep)||rel.startsWith(sep))fail('UNSAFE_LOCAL_OUTPUT');
  let current=realpathSync(root);
  for(const part of rel.split(sep)) {
    current=join(current,part);
    if(create)try {mkdirSync(current,{mode:0o700});} catch(error) {if(error.code!=='EEXIST')throw error;}
    let stat;
    try {stat=lstatSync(current);} catch(error) {if(!create&&error.code==='ENOENT')return;throw error;}
    if(!stat.isDirectory()||stat.isSymbolicLink())fail('UNSAFE_LOCAL_OUTPUT');
  }
}
function save(path,data) {
  // Refuse symlinks and existing outputs: reruns produce a fresh local directory.
  const fd=openSync(path,constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY|constants.O_NOFOLLOW,0o600);
  try {writeFileSync(fd,data);}finally{closeSync(fd);}
}
export const manualChecklist=`# First disabled test deployment — NOT AUTHORIZED BY THIS PLAN

This artifact is offline only. deploymentReady is false. No deploy command is
included. A human must obtain SEPARATE authorization for a future Worker-only
first deployment; migration, writes, Secrets, official fetching and Cron are not
part of that authorization.

Before that future action:
- Confirm the owner account, Worker name availability and D1 ownership through
  an authorized read-only Cloudflare interface. Current IDs are owner-reported.
- Review this clean commit, configuration hash and bundle hash; rerun the plan
  after any source/configuration change. Use the named test environment only.
- Keep SERVICE_ENABLED, ALLOW_FIXTURES and ALLOW_OFFICIAL_FETCH at 0.
- Keep Cron empty, workers_dev/preview_urls false, and no routes/custom domains.
- Verify no migration, seed, build hook, resource creation or secret command is
  chained to deployment. Do not use Premium/V2/Sites resources.
- Separately approve the single new disabled Worker deployment, target account
  and name. This tool cannot execute it and cannot establish remote readiness.

After the separately authorized first deployment:
- Inspect platform version/status and pinned D1 binding with read-only tools.
- Confirm the service stays disabled, no public entry/route/domain or Cron exists,
  no app Secrets were provisioned and no database operation ran.
- The D1 remote:false option controls local development binding behavior; it is
  NOT a remote write permission boundary. Disabled service gates remain mandatory.
- Without exposing a public URL, record any supported authorized invocation that
  proves SERVICE_DISABLED before database access; otherwise mark it unverified.
- Stop on any mismatch. First deployment has NO previous version to roll back to.
  Keep/disable entry points and service, do not enable routes or Cron; remediation
  needs explicit authorization. Code rollback cannot restore D1.
- 0001/0002 remote migrations remain NOT RUN and need separate future approval,
  backup/recovery conditions and isolated testing, as do any smoke writes.
`;
export async function preparePlan({service=resolve(import.meta.dirname,'..'),environment,bundle=build}={}) {
  if(Number(process.versions.node.split('.')[0])<24)fail('NODE_24_REQUIRED');
  const root=resolve(service,'..'),before=inspectGit(root);
  const configPath=join(service,'wrangler.jsonc'),text=readFileSync(configPath,'utf8');
  const parsed=ts.parseConfigFileTextToJson(configPath,text);
  if(parsed.error)fail('CONFIG_JSONC_INVALID');
  const policy=checkDeploymentPlanConfig(parsed.config,environment);
  // Fixed entry, no plugins or build hooks. write:false keeps a failed check from
  // leaving a usable artifact; nothing executes the bundled Worker.
  const artifact=await bundle({entryPoints:[join(service,'src/index.ts')],bundle:true,write:false,
    format:'esm',platform:'browser',target:'es2022',tsconfig:join(service,'tsconfig.json'),logLevel:'silent'});
  if(artifact.outputFiles?.length!==1)fail('BUNDLE_OUTPUT_INVALID');
  const after=inspectGit(root);
  if(after.head!==before.head||readFileSync(configPath,'utf8')!==text)fail('INPUT_CHANGED_DURING_PLAN');
  const directory=join(service,'.local','deployment-plans',crypto.randomUUID());
  // Every generated file must be ignored; no backups or artifacts enter Git.
  privateDirectory(directory,root,false);
  const ignored=git(root,['check-ignore','--',join(directory,'plan.json')]).trim();
  if(!ignored)fail('OUTPUT_NOT_GIT_IGNORED');
  privateDirectory(directory,root);
  const bytes=artifact.outputFiles[0].contents;
  const plan={protocol:'stock-lens-offline-deployment-plan-v1',...policy,git:after,
    createdAt:new Date().toISOString(),configurationSha256:hash(text),
    bundle:{file:'worker.mjs',bytes:bytes.length,sha256:hash(bytes)},
    migrations:['0001_market.sql','0002_transaction_guards.sql'].map(name=>({
      name,sha256:hash(readFileSync(join(service,'migrations',name))),status:'not run',
    })),
    checklistSha256:hash(manualChecklist),remoteActions:[],secrets:'not read or configured',
    authorizationsRequired:['first disabled Worker deployment','remote migration','Secrets','D1 writes','official fetch','Cron']};
  save(join(directory,'worker.mjs'),bytes);
  save(join(directory,'MANUAL-CHECKLIST.md'),manualChecklist);
  save(join(directory,'plan.json'),JSON.stringify(plan,null,2)+'\n');
  return {directory,plan};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const result=await preparePlan({environment:parseArguments(process.argv.slice(2))});
    console.log(JSON.stringify({offlineReady:true,deploymentReady:false,directory:result.directory,
      commit:result.plan.git.head,bundleSha256:result.plan.bundle.sha256,remoteActions:[]}));
  } catch(error) {
    // Never echo raw provider/tool errors, paths, credentials or config content.
    const code=/^[A-Z0-9_]+$/.test(error.message)?error.message:'OFFLINE_PLAN_FAILED';
    console.error(JSON.stringify({offlineReady:false,deploymentReady:false,error:code,remoteActions:[]}));process.exitCode=2;
  }
}
