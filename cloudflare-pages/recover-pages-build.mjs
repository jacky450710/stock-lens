import {execFileSync} from 'node:child_process';
import {mkdtemp,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const repository=fileURLToPath(new URL('../',import.meta.url));
const productionBranch='deploy/pages';
const productionRef='refs/heads/'+productionBranch;
const projects={
 source:'stock-lens-unlocked-jacky',
 locked:'stock-lens-locked-jacky',
};
const terminalFailure=new Set(['failure','canceled']);
const deployed=deployment=>deployment?.latest_stage?.name==='deploy'&&deployment.latest_stage.status==='success';
const commitOf=deployment=>deployment?.deployment_trigger?.metadata?.commit_hash;
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

// Start the normal Git build first. A stalled queue cannot be repaired by
// repeatedly polling it or adding another Git build to the same queue.
export async function waitForPagesGitBuild({deployment,revision,read,delay=wait,clock=Date.now,queueMs=90_000,limitMs=420_000}){
 const start=clock();
 let queuedSince=start;
 for(;;){
  if(commitOf(deployment)!==revision)throw Error('PAGES_DEPLOYMENT_REVISION_MISMATCH');
  if(deployed(deployment))return {deployment,reason:null};
  const {name:stage,status}=deployment.latest_stage||{};
  if(terminalFailure.has(status))return {deployment,reason:'git-'+status};
  const now=clock();
  if(stage!=='queued')queuedSince=now;
  if(now-queuedSince>=queueMs)return {deployment,reason:'git-queue-timeout'};
  if(now-start>=limitMs)return {deployment,reason:'git-deployment-timeout'};
  console.log(JSON.stringify({deploymentId:deployment.id,stage,status}));
  await delay(5000);
  deployment=await read(deployment.id);
 }
}

function verifyCheckout(revision){
 if(process.env.GITHUB_REF!==productionRef||!(/^[a-f0-9]{40}$/.test(revision)))throw Error('PAGES_RECOVERY_REF_INVALID');
 const git=(...args)=>execFileSync('git',args,{cwd:repository,encoding:'utf8',timeout:30_000}).trim();
 if(git('rev-parse','HEAD')!==revision||git('ls-remote','origin',productionRef)!==revision+'\t'+productionRef)
  throw Error('PAGES_RECOVERY_COMMIT_SUPERSEDED');
}

// Use the prebundled Pages output and the project's existing deployment
// settings. Running the upload outside the checkout keeps the generated
// Wrangler config out of the deployment. Build children receive no Pages token.
export async function uploadPreparedPages({variant,revision,account,token}){
 const project=projects[variant];
 if(!project||!token)throw Error('PAGES_RECOVERY_CONFIG_INVALID');
 verifyCheckout(revision);
 const site=resolve(repository,'web',variant);
 const {CLOUDFLARE_PAGES_API_TOKEN,CLOUDFLARE_API_TOKEN,...buildEnv}=process.env;
 execFileSync(process.execPath,['../../cloudflare-pages/build.mjs'],{
  cwd:site,env:{...buildEnv,CF_PAGES_COMMIT_SHA:revision},stdio:'inherit',timeout:300_000,
 });
 const output=resolve(site,'pages-dist');
 if(!(await stat(resolve(output,'_worker.js'))).isFile()||!(await stat(resolve(output,'_routes.json'))).isFile())
  throw Error('PAGES_RECOVERY_WORKER_MISSING');
 verifyCheckout(revision);
 const uploadDirectory=await mkdtemp(resolve(tmpdir(),'stock-lens-pages-upload-'));
 try{
  execFileSync(process.execPath,[resolve(site,'node_modules/wrangler/bin/wrangler.js'),'pages','deploy',output,
   '--project-name',project,'--branch',productionBranch,'--commit-hash',revision,'--commit-dirty=false','--no-bundle'],{
   cwd:uploadDirectory,env:{...buildEnv,CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token,
    WRANGLER_SEND_METRICS:'false'},stdio:'inherit',timeout:180_000,
  });
 }finally{
  await rm(uploadDirectory,{recursive:true,force:true});
 }
}

export async function waitForPagesRecovery({revision,canonical,delay=wait,attempts=20}){
 for(let i=0;i<attempts;i++){
  const current=await canonical();
  // The upload API may finish the queued build using its existing deployment ID.
  if(current?.id&&commitOf(current)===revision&&deployed(current))return current;
  if(i+1<attempts)await delay(3000);
 }
 throw Error('PAGES_RECOVERY_CANONICAL_REVISION_NOT_CONFIRMED');
}
