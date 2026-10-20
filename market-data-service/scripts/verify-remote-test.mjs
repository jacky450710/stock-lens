// Credentials arrive on stdin from a hidden owner-local prompt, never argv/env/files.
import {build} from 'esbuild';
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
process.chdir(resolve(import.meta.dirname,'..'));
const [mode,base,date,kind]=process.argv.slice(2);
if(!['update','queue','tick','read','tpex'].includes(mode)||!/^\d{4}-\d{2}-\d{2}$/.test(date||''))throw Error('MODE_URL_DATE_REQUIRED');
const url=new URL(base);
if(url.protocol!=='https:'||!/^stock-lens-market-data-test\.[a-z0-9-]+\.workers\.dev$/.test(url.hostname)||url.pathname!=='/'||url.search||url.hash||url.username||url.password)throw Error('EXACT_TEST_WORKER_HOST_REQUIRED');
if(mode==='tpex'&&!['price','institutional'].includes(kind))throw Error('TPEX_KIND_REQUIRED');
let text='';for await(const chunk of process.stdin){text+=chunk;if(text.length>16384)throw Error('CREDENTIAL_INPUT_LIMIT');}
const keys=JSON.parse(text);
if(typeof keys.admin!=='string'||typeof keys.reader!=='string'||keys.admin.length<32||keys.reader.length<32||keys.admin===keys.reader)throw Error('DISTINCT_TEST_KEYS_REQUIRED');
text='';
const directory=resolve('.local/remote-test');mkdirSync(directory,{recursive:true,mode:0o700});
await build({entryPoints:['src/client.ts'],bundle:true,platform:'node',format:'esm',outfile:directory+'/client.mjs',tsconfig:'tsconfig.json'});
const client=await import(pathToFileURL(directory+'/client.mjs'));
const http=[];let requests=0;
const request=async(path,body)=>{
 if(++requests>210)throw Error('REMOTE_REQUEST_BUDGET_EXCEEDED');
 const method=body===undefined?'GET':'POST',payload=body===undefined?'':JSON.stringify(body);
 const response=await fetch(new URL(path,url),{method,headers:await client.signedHeaders(keys.admin,'admin',method,path,payload),...(payload?{body:payload}:{}),redirect:'error',signal:AbortSignal.timeout(25000)});
 http.push({path:path.split('?')[0],status:response.status});
 if(!response.ok)throw Error('REMOTE_HTTP_'+response.status+'_STOP_NO_RETRY');return response.json();
};
const statePath=directory+'/job-'+date+'-'+createHash('sha256').update(url.origin).digest('hex').slice(0,12)+'.json';
const stableKey=createHash('sha256').update(url.origin+':TWSE:official:'+date).digest('hex').slice(0,32).replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/,'$1-$2-$3-$4-$5');
let state=existsSync(statePath)?JSON.parse(readFileSync(statePath,'utf8')):{origin:url.origin,date,idempotencyKey:stableKey};
if(state.origin!==url.origin||state.date!==date)throw Error('REMOTE_STATE_SCOPE_MISMATCH');
const save=()=>writeFileSync(statePath,JSON.stringify(state,null,2),{mode:0o600});
try {
 if(mode==='tpex'){const result=await request('/admin/source-check/tpex',{kind,date});console.log(JSON.stringify(result,null,2));if(!result.valid)process.exitCode=1;}
 else if(mode==='tick'){console.log(JSON.stringify(await request('/admin/test-scheduler/tick',{}),null,2));}
 else {
  if(['update','queue'].includes(mode)){
   if(!state.jobId){const job=await request('/admin/jobs',{tradeDate:date,idempotencyKey:state.idempotencyKey});state.jobId=job.id;save();}
   let job=await request('/admin/jobs/'+state.jobId);let steps=0;
   if(mode==='update')while(job.stage!=='complete'){
    if(++steps>200||['failed','resource_exceeded'].includes(job.stage))throw Error('REMOTE_JOB_STOP_'+job.stage);
    job=(await request('/admin/jobs/'+state.jobId+'/step',{batchSize:25})).job;
   }
   state={...state,stage:job.stage,stepsThisRun:steps};save();
   if(mode==='queue'){console.log(JSON.stringify({...state,http},null,2));process.exit(0);}
  }
  let readerRequests=0;
  const snapshot=await client.readCompatibleSnapshot(url.origin,keys.reader,date,{fetch:async(input,options)=>{
   if(++readerRequests>50)throw Error('READER_PAGE_BUDGET_EXCEEDED');
   const response=await fetch(input,{...options,redirect:'error'});http.push({path:'/v1/snapshot',status:response.status});return response;
  }});
  const receipt={origin:url.origin,date:snapshot.dataDate,generation:snapshot.generation,recordCount:snapshot.data.rows.length,completeness:snapshot.data.completeness,rootHash:snapshot.rootHash,checksum:'all rows and root verified by existing Reader',stepsThisRun:state.stepsThisRun??null,readerRequests,http,verifiedAt:new Date().toISOString(),memberDataTouched:false};
  // Keep quote payloads, keys and signatures out of reports.
  writeFileSync(directory+'/reader-'+date+'.json',JSON.stringify(receipt,null,2),{mode:0o600});console.log(JSON.stringify(receipt,null,2));
 }
}catch(error){console.error(JSON.stringify({error:/^[A-Z0-9_]+$/.test(error.message)?error.message:'REMOTE_NETWORK_ERROR_STOP_NO_RETRY',http}));process.exitCode=1;}
finally{keys.admin='';keys.reader='';}
