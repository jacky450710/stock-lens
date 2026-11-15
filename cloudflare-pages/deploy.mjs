import {readFile,writeFile,mkdir,cp,rm,readdir,chmod} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';import {execFile} from 'node:child_process';import {promisify} from 'node:util';import {createHash} from 'node:crypto';import {fileURLToPath} from 'node:url';
import {preparePages} from './prepare-pages.mjs';
const run=promisify(execFile),ROOT=resolve(process.env.DEPLOY_ROOT||'/deploy'),repo=resolve(ROOT,'repo'),dry=process.env.PAGES_DRY_RUN!=='0';
const ACCOUNT='f3daff96c8ef17ca3dc70c3ef051546e',SOURCE_ID='appgprj_6ac7d3e5dd448191a733e606cae4b7b2',LOCKED_ID='appgprj_6ad569d4c89c8191a573bd4568f3bcda';
const digest=s=>createHash('sha256').update(s).digest('hex');let logPath;const report={startedAt:new Date().toISOString(),mode:dry?'dry-run':'publish',state:'RUNNING',sites:[],errors:[]};
async function log(event,extra={}){const row=JSON.stringify({time:new Date().toISOString(),event,...extra});console.log(row);if(logPath)await import('node:fs/promises').then(fs=>fs.appendFile(logPath,row+'\n'));}
async function command(bin,args,cwd,env=process.env){try{return await run(bin,args,{cwd,env,maxBuffer:12*1024*1024});}catch(e){await log('COMMAND_ERROR',{program:bin,code:String(e.code||1),detail:String(e.stderr||e.stdout||'').slice(-1800).replace(/[A-Za-z0-9+\/=_-]{32,}/g,'[redacted]')});throw Error('COMMAND_FAILED:'+bin+':'+String(e.code||1));}}
async function configFile(name,keys){const file=resolve(ROOT,name);await chmod(file,0o600);const data=JSON.parse(await readFile(file,'utf8'));for(const key of keys)if(typeof data[key]!=='string'||!data[key]||/^SET_|REPLACE|CHANGEME/.test(data[key]))throw Error('SECRET_NOT_CONFIGURED:'+key);return data;}
async function api(path,method='GET',body){const response=await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}${path}`,{method,headers:{Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});const data=await response.json();if(!response.ok||!data.success){if(response.status===404&&method==='GET')return null;throw Error('CF_API_'+response.status+':'+(data.errors?.map(e=>e.code).join(',')||'UNKNOWN'));}return data.result;}
async function projectConfig(name,secrets){let project=await api('/pages/projects/'+name);if(!project)project=await api('/pages/projects','POST',{name,production_branch:'main'});await api('/pages/projects/'+name,'PATCH',{deployment_configs:{production:{compatibility_date:'2026-11-15',compatibility_flags:['nodejs_compat'],env_vars:{...project.deployment_configs?.production?.env_vars,...Object.fromEntries(Object.entries(secrets).map(([k,value])=>[k,{type:'secret_text',value}]))}}}});}
try{
 await mkdir(resolve(ROOT,'logs'),{recursive:true});await mkdir(resolve(ROOT,'state'),{recursive:true});logPath=resolve(ROOT,'logs',new Date().toISOString().replace(/[:.]/g,'-')+'.jsonl');
 if(process.env.CLOUDFLARE_ACCOUNT_ID!==ACCOUNT)throw Error('CLOUDFLARE_ACCOUNT_MISMATCH');
 if(!dry&&(!process.env.CLOUDFLARE_API_TOKEN||/^SET_/.test(process.env.CLOUDFLARE_API_TOKEN)))throw Error('CLOUDFLARE_API_TOKEN_MISSING');
 const names={source:process.env.SOURCE_PROJECT||'stock-lens-unlocked-jacky',locked:process.env.LOCKED_PROJECT||'stock-lens-locked-jacky'};for(const name of Object.values(names))if(!/^[a-z0-9][a-z0-9-]{1,55}$/.test(name))throw Error('PAGES_PROJECT_NAME_INVALID');if(names.source===names.locked)throw Error('PAGES_PROJECTS_MUST_DIFFER');
 const source=await configFile('source-secrets.json',['STOCK_LENS_MODE','DATA_JOB_OWNER_PRIVATE','R2_ACCESS_KEY_ID','R2_SECRET_ACCESS_KEY','MARKET_READER_V2_SECRET']),locked=await configFile('locked-secrets.json',['STOCK_LENS_MODE','LOCKED_V2_GATEWAY_SECRET','LOCKED_V2_READER_SECRET','LOCKED_V2_READER_DISPATCH_TOKEN']);
 const sourceOrigin=`https://${names.source}.pages.dev`;if(source.STOCK_LENS_MODE!=='unlocked'||source.DATA_JOB_OWNER_PRIVATE!=='1'||locked.STOCK_LENS_MODE!=='locked'||locked.LOCKED_V2_SITE_ID!==LOCKED_ID)throw Error('MODE_OR_IDENTITY_MISMATCH');
 if(source.MARKET_READER_V2_SECRET!==locked.LOCKED_V2_READER_SECRET||source.MARKET_READER_V2_SECRET.length<32||locked.LOCKED_V2_GATEWAY_SECRET.length<32)throw Error('READER_OR_GATEWAY_SECRET_MISMATCH');
 if(locked.LOCKED_V2_MEMBER_BACKEND!=='supabase'||locked.LOCKED_V2_MEMBER_GATEWAY_URL!=='https://hjlsuzqnomxfqpskposg.supabase.co/functions/v1/locked-v2-member-gateway')throw Error('EXISTING_MEMBER_GATEWAY_REQUIRED');
 locked.LOCKED_V2_MARKET_READER_URL=sourceOrigin+'/api/locked-v2-market-reader';
 const status=await command('git',['status','--porcelain'],repo);if(status.stdout.trim())throw Error('DEPLOY_REPOSITORY_DIRTY');
 await command('git',['fetch','--prune','origin','deploy/pages'],repo);await command('git',['merge','--ff-only','FETCH_HEAD'],repo);const sha=(await command('git',['rev-parse','HEAD'],repo)).stdout.trim();report.commit=sha;
 const configDigest=digest(JSON.stringify({names,source,locked})),statePath=resolve(ROOT,'state','published.json');let previous;try{previous=JSON.parse(await readFile(statePath,'utf8'));}catch{}
 if(!dry&&previous?.commit===sha&&previous?.configDigest===configDigest){report.state='UNCHANGED';await log('UNCHANGED',{commit:sha});}
 else{
 const buildRoot=resolve(ROOT,'builds',sha);await mkdir(buildRoot,{recursive:true});const safeEnv={...process.env};for(const k of ['CLOUDFLARE_API_TOKEN','GITHUB_READ_TOKEN'])delete safeEnv[k];
 const builds=[];for(const variant of ['source','locked']){
  const origin=resolve(repo,'web',variant),dir=resolve(buildRoot,variant);await cp(origin,dir,{recursive:true,filter:p=>!/(^|\/)(node_modules|dist|\.git|\.sites-runtime|\.wrangler)(\/|$)/.test(p)});
  const identity=JSON.parse(await readFile(resolve(dir,'.openai/hosting.json'),'utf8')).project_id;if(identity!==(variant==='source'?SOURCE_ID:LOCKED_ID))throw Error('BUILD_IDENTITY_MISMATCH');
  // Only the isolated Pages build pins its signed Reader to this Pages Source origin.
  const protocol=resolve(dir,'lib/market-reader-protocol.ts'),old=await readFile(protocol,'utf8');if(!old.includes("export const MARKET_READER_ORIGIN='"))throw Error('READER_PIN_PATTERN_CHANGED');await writeFile(protocol,old.replace(/export const MARKET_READER_ORIGIN='[^']+';/,`export const MARKET_READER_ORIGIN='${sourceOrigin}';`));
  await log('BUILD_START',{variant,commit:sha});await command('npm',['ci','--no-audit','--no-fund'],dir,safeEnv);await command('npm',['run','build'],dir,safeEnv);
  const out=await preparePages(dir,resolve(dir,'pages-dist'));const config=resolve(dir,'wrangler.json');await writeFile(config,JSON.stringify({name:names[variant],pages_build_output_dir:out,compatibility_date:'2026-11-15',compatibility_flags:['nodejs_compat']}));builds.push({variant,dir,out,config});await log('BUILD_PASS',{variant});
 }
 if(dry){report.state='DRY_RUN_BUILT_NOT_PUBLISHED';report.sites=builds.map(b=>({variant:b.variant,state:'BUILT_NOT_PUBLISHED'}));}
 else{
  // Both builds finish first; Source publishes before Locked, preserving Reader compatibility.
  for(const b of builds){await projectConfig(names[b.variant],b.variant==='source'?source:locked);const before=await api('/pages/projects/'+names[b.variant]);await command(resolve(b.dir,'node_modules/.bin/wrangler'),['pages','deploy',b.out,'--project-name',names[b.variant],'--branch','main','--commit-hash',sha,'--commit-dirty=false'],b.dir);const project=await api('/pages/projects/'+names[b.variant]);const deployment=project.canonical_deployment;if(!deployment?.id||deployment.id===before.canonical_deployment?.id||deployment.latest_stage?.status!=='success')throw Error('PAGES_DEPLOYMENT_NOT_CONFIRMED:'+b.variant);
   const publicUrl=`https://${names[b.variant]}.pages.dev/`,response=await fetch(publicUrl,{redirect:'manual',signal:AbortSignal.timeout(30000)});if(response.status!==200)throw Error('PUBLIC_PAGE_HTTP_'+response.status+':'+b.variant);const html=await response.text();if(/chatgpt\.com\/auth|accounts\.openai\.com/.test(response.headers.get('location')||'')||!html.includes('<html'))throw Error('PUBLIC_PAGE_NOT_VERIFIED:'+b.variant);
   report.sites.push({variant:b.variant,url:publicUrl,deploymentId:deployment.id,state:'PUBLISHED_HTTP_200'});await log('PUBLISHED',{variant:b.variant,url:publicUrl,deploymentId:deployment.id});
  }
  report.state='DUAL_PUBLISHED';await writeFile(statePath,JSON.stringify({commit:sha,configDigest,sites:report.sites,publishedAt:new Date().toISOString()},null,2));
 }
 const dirs=(await readdir(resolve(ROOT,'builds'),{withFileTypes:true})).filter(d=>d.isDirectory()).map(d=>d.name).filter(n=>/^[a-f0-9]{40}$/.test(n));const keep=new Set([sha,previous?.commit]);for(const old of dirs)if(!keep.has(old))await rm(resolve(ROOT,'builds',old),{recursive:true});
 }
}catch(e){report.state=report.sites.length?'PARTIAL_DEPLOYMENT_RETRY_REQUIRED':'FAILED_KEEP_PREVIOUS';report.errors.push(e instanceof Error?e.message:'DEPLOY_FAILED');process.exitCode=1;await log('FAILED',{reason:report.errors.at(-1)});}
finally{report.finishedAt=new Date().toISOString();await mkdir(resolve(ROOT,'state'),{recursive:true});await writeFile(resolve(ROOT,'state','last-run.json'),JSON.stringify(report,null,2));}
