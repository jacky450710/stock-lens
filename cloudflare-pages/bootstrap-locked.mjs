import {mkdir,writeFile} from 'node:fs/promises';import {pagesRuntimeConfig,LOCKED_ID} from './runtime-config.mjs';
const account='f3daff96c8ef17ca3dc70c3ef051546e',source='stock-lens-unlocked-jacky',locked='stock-lens-locked-jacky',token=process.env.CLOUDFLARE_PAGES_API_TOKEN,keys=['LOCKED_V2_GATEWAY_SECRET','LOCKED_V2_READER_SECRET'],report={account,project:locked,state:'NOT_STARTED',secretsCopied:false};
import {waitForPagesGitBuild,uploadPreparedPages,waitForPagesRecovery} from './recover-pages-build.mjs';
async function api(path,method='GET',body){const form=body instanceof FormData,r=await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/pages/projects${path}`,{method,headers:{Authorization:'Bearer '+token,...(form?{}:{'Content-Type':'application/json'})},...(body?{body:form?body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});const j=await r.json();if(r.status===404&&method==='GET')return null;if(!r.ok||!j.success)throw Error('CLOUDFLARE_'+r.status+':'+(j.errors?.map(e=>e.code).join(',')||'UNKNOWN'));return j.result;}
try{
 if(!token){report.state='CLOUDFLARE_DEPLOY_AUTHORIZATION_REQUIRED';report.requiredGithubSecret='CLOUDFLARE_PAGES_API_TOKEN';}
 else{let project=await api('/'+locked);
 if(!project){const parent=await api('/'+source);if(parent?.source?.type!=='github'||parent.source.config?.owner!=='jacky450710'||parent.source.config?.repo_name!=='stock-lens')throw Error('SOURCE_GIT_CONFIGURATION_MISMATCH');const cfg=pagesRuntimeConfig(LOCKED_ID,locked,source),git={...parent.source,config:{...parent.source.config,production_branch:'deploy/pages',deployments_enabled:true,production_deployments_enabled:true}};project=await api('','POST',{name:locked,production_branch:'deploy/pages',source:git,build_config:{...parent.build_config,root_dir:'web/locked',build_command:'node ../../cloudflare-pages/build.mjs',destination_dir:'pages-dist'},deployment_configs:{production:{compatibility_date:cfg.compatibility_date,compatibility_flags:cfg.compatibility_flags,env_vars:Object.fromEntries(Object.entries(cfg.vars).map(([name,value])=>[name,{type:'plain_text',value}]))}}});report.projectCreated=true;}
 if(project.source?.type!=='github'||project.source.config?.owner!=='jacky450710'||project.source.config?.repo_name!=='stock-lens')throw Error('LOCKED_GIT_CONFIGURATION_MISMATCH');if(project.build_config?.root_dir!=='web/locked'||project.production_branch!=='deploy/pages')throw Error('LOCKED_BUILD_ROOT_MISMATCH');
 // Update only R2 bindings. Never send or replace env_vars / existing Secrets.
 const production=project.deployment_configs?.production||{},binding=production.r2_buckets?.STOCK_LENS_R2;
 if(binding?.name!=='stock-lens-private'){project=await api('/'+locked,'PATCH',{deployment_configs:{production:{r2_buckets:{...(production.r2_buckets||{}),STOCK_LENS_R2:{name:'stock-lens-private'}}}}});report.bindingConfiguredByThisRun=true;}
 report.directR2BindingConfigured=project.deployment_configs?.production?.r2_buckets?.STOCK_LENS_R2?.name==='stock-lens-private';if(!report.directR2BindingConfigured)throw Error('LOCKED_R2_BINDING_NOT_CONFIGURED');
 report.url='https://'+project.subdomain;report.gitBranch=project.production_branch;const vars=project.deployment_configs?.production?.env_vars||{};report.configuredSecrets=Object.fromEntries(keys.map(k=>[k,!!vars[k]]));report.requiredCloudflareSecrets=keys.filter(k=>k!=='LOCKED_V2_READER_SECRET'&&!vars[k]);report.sourceReaderPinned=vars.LOCKED_V2_MARKET_READER_URL?.value===`https://${source}.pages.dev/api/locked-v2-market-reader`;
 const releases=await api('/'+locked+'/deployments?env=production'),expected=process.env.GITHUB_SHA;let deployment=expected?releases?.find(d=>d.deployment_trigger?.metadata?.commit_hash===expected):releases?.[0];report.expectedCommit=expected||null;const refresh=Number(process.env.GITHUB_RUN_ATTEMPT||1)>1;report.runtimeRefreshRequested=refresh;if(refresh)deployment=undefined;
 if(!deployment){const form=new FormData();form.set('branch','deploy/pages');deployment=await api('/'+locked+'/deployments','POST',form);report.deploymentStarted=true;}
 const checked=await waitForPagesGitBuild({deployment,revision:expected,read:id=>api('/'+locked+'/deployments/'+id)});
 deployment=checked.deployment;
 if(checked.reason){
  report.recovery={reason:checked.reason,previousDeploymentId:deployment.id};
  console.log(JSON.stringify(report.recovery));
  await uploadPreparedPages({variant:'locked',revision:expected,account,token});
  deployment=await waitForPagesRecovery({revision:expected,previousId:deployment.id,
   canonical:async()=>(await api('/'+locked)).canonical_deployment});
 }
 report.deploymentId=deployment.id;report.deploymentStatus=deployment.latest_stage?.status;report.deployedReaderTransport=deployment.env_vars?.LOCKED_V2_READER_TRANSPORT?.value||null;report.deployedR2Binding=deployment.r2_buckets?.STOCK_LENS_R2?.name||null;report.commit=deployment.deployment_trigger?.metadata?.commit_hash||null;report.previewUrl=deployment.url;if(report.deploymentStatus!=='success')throw Error('LOCKED_DEPLOYMENT_'+String(report.deploymentStatus).toUpperCase());report.state=report.requiredCloudflareSecrets.length?'DEPLOYED_WAITING_FOR_SECRETS':'DEPLOYED_PENDING_MEMBER_ACCEPTANCE';}
}catch(e){report.state='BOOTSTRAP_FAILED';report.error=e.message;process.exitCode=1;}
finally{await mkdir('pages-verification',{recursive:true});await writeFile('pages-verification/locked-bootstrap.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));}
