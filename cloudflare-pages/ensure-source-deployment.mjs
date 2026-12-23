import {mkdir,writeFile} from 'node:fs/promises';
import {SOURCE_PUBLIC_FETCH_FLAG} from './runtime-config.mjs';
import {waitForPagesGitBuild,uploadPreparedPages,waitForPagesRecovery} from './recover-pages-build.mjs';
const account='f3daff96c8ef17ca3dc70c3ef051546e',project='stock-lens-unlocked-jacky',revision=process.env.GITHUB_SHA,token=process.env.CLOUDFLARE_PAGES_API_TOKEN;
const report={project,expectedRevision:revision,configurationChanged:false};
async function api(path,method='GET',body){const r=await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/pages/projects/${project}${path}`,{method,headers:{Authorization:'Bearer '+token,...(typeof body==='string'?{'Content-Type':'application/json'}:{})},...(body?{body}:{}),signal:AbortSignal.timeout(30000)}),j=await r.json();if(!r.ok||!j.success)throw Error('CLOUDFLARE_'+r.status);return j.result;}
try{
 if(!token||!/^[a-f0-9]{40}$/.test(revision||''))throw Error('DEPLOYMENT_CONFIGURATION_MISSING');
 const p=await api('');if(p.source?.config?.owner!=='jacky450710'||p.source?.config?.repo_name!=='stock-lens'||p.build_config?.root_dir!=='web/source'||p.production_branch!=='deploy/pages')throw Error('SOURCE_PROJECT_MISMATCH');
 // A queue-recovery upload intentionally uses the project's runtime settings.
 // Enable routing of the aggregate's bounded calls back through public Source.
 const flags=p.deployment_configs?.production?.compatibility_flags??[];
 if(!flags.includes(SOURCE_PUBLIC_FETCH_FLAG)){
  const saved=await api('','PATCH',JSON.stringify({deployment_configs:{production:{
   compatibility_flags:[...new Set([...flags,SOURCE_PUBLIC_FETCH_FLAG])],
  }}}));
  if(!saved.deployment_configs?.production?.compatibility_flags?.includes(SOURCE_PUBLIC_FETCH_FLAG)){
   throw Error('SOURCE_PUBLIC_FETCH_FLAG_NOT_ENABLED');
  }
  report.configurationChanged=true;
 }
 report.publicFetchEnabled=true;
 const ds=await api('/deployments?env=production');let d=ds.find(x=>x.deployment_trigger?.metadata?.commit_hash===revision);
 // A build queued before the flag was enabled may carry the previous settings.
 if(!d||report.configurationChanged){const form=new FormData();form.set('branch','deploy/pages');d=await api('/deployments','POST',form);report.deploymentStarted=true;}
 const checked=await waitForPagesGitBuild({deployment:d,revision,read:id=>api('/deployments/'+id)});
 d=checked.deployment;
 if(checked.reason){
  report.recovery={reason:checked.reason,previousDeploymentId:d.id};
  console.log(JSON.stringify(report.recovery));
  await uploadPreparedPages({variant:'source',revision,account,token});
  d=await waitForPagesRecovery({revision,canonical:async()=>(await api('')).canonical_deployment});
 }
 report.deploymentId=d.id;report.revision=d.deployment_trigger?.metadata?.commit_hash;report.status=d.latest_stage.status;report.url=d.url;if(report.revision!==revision)throw Error('SOURCE_DEPLOYMENT_REVISION_MISMATCH');
}catch(e){report.error=e.message;process.exitCode=1;}
finally{await mkdir('pages-verification',{recursive:true});await writeFile('pages-verification/source-deployment.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));}
