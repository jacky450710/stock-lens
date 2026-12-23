import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';

for(const configured of [false,true]){
 test('Source deployment preserves bindings and configures public Worker routing only when needed ('+configured+')',async()=>{
  const before={cwd:process.cwd(),fetch:globalThis.fetch,token:process.env.CLOUDFLARE_PAGES_API_TOKEN,sha:process.env.GITHUB_SHA};
  const dir=await mkdtemp(resolve(tmpdir(),'source-deploy-test-')),sha='a'.repeat(40),calls=[];
  const flags=['nodejs_compat','existing_fixture_flag',...(configured?['global_fetch_strictly_public']:[])];
  const project={production_branch:'deploy/pages',source:{config:{owner:'jacky450710',repo_name:'stock-lens'}},
   build_config:{root_dir:'web/source'},deployment_configs:{production:{compatibility_flags:flags,
    env_vars:{fixture:{type:'secret_text'}}}}};
  const deployment=id=>({id,url:'https://fixture.invalid',deployment_trigger:{metadata:{commit_hash:sha}},
   latest_stage:{name:'deploy',status:'success'}});
  process.chdir(dir);
  process.env.CLOUDFLARE_PAGES_API_TOKEN='synthetic-deployment-test-token';
  process.env.GITHUB_SHA=sha;
  globalThis.fetch=async(url,init)=>{
   const path=new URL(url).pathname;
   calls.push(init.method);
   let result;
   if(path.endsWith('/stock-lens-unlocked-jacky')&&init.method==='GET')result=project;
   else if(path.endsWith('/stock-lens-unlocked-jacky')&&init.method==='PATCH'){
    assert.equal(init.headers['Content-Type'],'application/json');
    const payload=JSON.parse(init.body);
    assert.deepEqual(payload,{deployment_configs:{production:{
     compatibility_flags:[...flags,'global_fetch_strictly_public'],
    }}});
    project.deployment_configs.production.compatibility_flags=payload.deployment_configs.production.compatibility_flags;
    result=project;
   }else if(path.endsWith('/deployments')&&init.method==='GET')result=[deployment('old-fixture')];
   else if(path.endsWith('/deployments')&&init.method==='POST'){
    assert(init.body instanceof FormData);
    assert.equal(init.body.get('branch'),'deploy/pages');
    result=deployment('new-fixture');
   }else throw Error('UNEXPECTED_MUTATION');
   return Response.json({success:true,result});
  };
  try{
   await import('../ensure-source-deployment.mjs?fixture='+configured);
   const text=await readFile('pages-verification/source-deployment.json','utf8'),report=JSON.parse(text);
   assert.equal(report.status,'success');
   assert.equal(report.revision,sha);
   assert.equal(report.configurationChanged,!configured);
   assert.equal(report.publicFetchEnabled,true);
   assert.deepEqual(calls,configured?['GET','GET']:['GET','PATCH','GET','POST']);
   assert(!text.includes(process.env.CLOUDFLARE_PAGES_API_TOKEN));
  }finally{
   process.chdir(before.cwd);globalThis.fetch=before.fetch;
   for(const [key,value]of [['CLOUDFLARE_PAGES_API_TOKEN',before.token],['GITHUB_SHA',before.sha]]){
    if(value===undefined)delete process.env[key];else process.env[key]=value;
   }
   await rm(dir,{recursive:true});
  }
 });
}
