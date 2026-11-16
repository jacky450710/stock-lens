import {mkdir,writeFile} from 'node:fs/promises';
const token=process.env.CLOUDFLARE_PAGES_API_TOKEN,account='f3daff96c8ef17ca3dc70c3ef051546e';
if(!token)throw Error('DEPLOY_AUTH_MISSING');
const vars=v=>Object.entries(v||{}).filter(([k])=>/^(LOCKED_V2_|MARKET_READER_V2_)/.test(k)).map(([name,x])=>({name,type:x?.type||'unknown'}));
async function read(project,path=''){const r=await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/pages/projects/${project}${path}`,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(30000)}),j=await r.json();if(!r.ok||!j.success)throw Error('CLOUDFLARE_'+r.status);return j.result;}
const report={valuesIncluded:false,projects:[]};
for(const project of ['stock-lens-locked-jacky','stock-lens-unlocked-jacky']){
 const p=await read(project),ds=await read(project,'/deployments?env=production'),d=ds[0];
 const environments=Object.fromEntries(Object.entries(p.deployment_configs||{}).map(([name,c])=>[name,{variables:vars(c.env_vars),bindingCategories:Object.keys(c).filter(k=>/secret|binding|service/.test(k))}]));
 report.projects.push({project,environments,latestProduction:d?{id:d.id,commit:d.deployment_trigger?.metadata?.commit_hash,variables:vars(d.env_vars)}:null});
}
await mkdir('pages-verification',{recursive:true});await writeFile('pages-verification/binding-names.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
