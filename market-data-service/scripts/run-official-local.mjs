// Real official payload -> existing Worker/HMAC -> bounded Writer -> disk SQLite
// -> reopen -> authenticated Reader. Never calls Cloudflare or a Sites endpoint.
import {readFileSync,writeFileSync,mkdirSync,existsSync,chmodSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomBytes,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {localDatabase} from './local-sqlite.mjs';

const args=process.argv.slice(2),date=args[0];
if(!/^\d{4}-\d{2}-\d{2}$/.test(date||'')||!((args.length===3&&args[1]==='--input')||(args.length===2&&args[1]==='--fetch-official')||(args.length===2&&args[1]==='--resume'))) throw Error('Use: DATE --input FILE | DATE --fetch-official | DATE --resume');
const directory=resolve('.local/official-run-'+date),marker=directory+'/run.json',resume=args[1]==='--resume';
if(!resume&&existsSync(directory)) throw Error('LOCAL_RUN_EXISTS_USE_RESUME');
if(resume&&!existsSync(marker)) throw Error('LOCAL_RUN_NOT_FOUND');
if(!resume)mkdirSync(directory,{recursive:true,mode:0o700});
for(const name of ['index','client']) await build({entryPoints:['src/'+name+'.ts'],bundle:true,format:'esm',platform:'node',outfile:directory+'/'+name+'.mjs',tsconfig:'tsconfig.json'});
const worker=(await import(pathToFileURL(directory+'/index.mjs'))).default;
const client=await import(pathToFileURL(directory+'/client.mjs'));
const source='https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date='+date.replaceAll('-','')+'&type=ALLBUT0999&response=json';
let state=resume?JSON.parse(readFileSync(marker,'utf8')):{date,source,idempotencyKey:crypto.randomUUID(),sourceMode:args[1]==='--input'?'saved-official-payload-owner-supplied':'single-live-official-request',sourceHttp:null};
if(state.date!==date||state.source!==source)throw Error('LOCAL_RUN_SCOPE_MISMATCH');
const persist=()=>writeFileSync(marker,JSON.stringify(state,null,2),{mode:0o600});
if(!resume){
  let raw;
  if(args[1]==='--input')raw=readFileSync(args[2]);
  else {
    const fetched=spawnSync('curl',['--silent','--show-error','--proto','=https','--max-redirs','0','--max-time','15','--max-filesize','2000000','--output',directory+'/official.json','--write-out','%{http_code}\t%{content_type}',source],{encoding:'utf8',timeout:18000});
    const [status,type]=String(fetched.stdout).split('\t');
    if(fetched.status!==0||status!=='200'||!/application\/json/i.test(type||''))throw Error('SINGLE_OFFICIAL_REQUEST_FAILED_NO_RETRY');
    state.sourceHttp=200;raw=readFileSync(directory+'/official.json');
  }
  if(raw.length>2000000)throw Error('OFFICIAL_SIZE_LIMIT');
  JSON.parse(raw.toString('utf8')); // Never import HTML as a successful response.
  writeFileSync(directory+'/official.json',raw,{mode:0o600});
  state.sourceSha256=createHash('sha256').update(raw).digest('hex');persist();
}
const raw=readFileSync(directory+'/official.json');
if(createHash('sha256').update(raw).digest('hex')!==state.sourceSha256)throw Error('SAVED_SOURCE_HASH_MISMATCH');
const databasePath=directory+'/market.sqlite';
let connection=localDatabase(databasePath,{initialize:!existsSync(databasePath)});chmodSync(databasePath,0o600);
const env={MARKET_DB:connection.db,SERVICE_ENABLED:'1',ALLOW_FIXTURES:'0',ALLOW_OFFICIAL_FETCH:'1',ADMIN_KEY:randomBytes(32).toString('hex'),READER_KEY:randomBytes(32).toString('hex')};
const originalFetch=globalThis.fetch;let adapterCalls=0,steps=0;
globalThis.fetch=async(url,options)=>{
  if(String(url)!==source||options?.redirect!=='manual'||++adapterCalls>1)throw Error('LOCAL_NETWORK_DENIED');
  return new Response(raw,{headers:{'content-type':'application/json'}});
};
const request=async(path,body)=>{
  const method=body===undefined?'GET':'POST',text=body===undefined?'':JSON.stringify(body);
  const headers=await client.signedHeaders(env.ADMIN_KEY,'admin',method,path,text);
  const response=await worker.fetch(new Request('http://localhost'+path,{method,headers,...(text?{body:text}:{})}),env);
  const result=await response.json();if(!response.ok)throw Error(result.error||'LOCAL_WORKER_REJECTED');return result;
};
try {
  const created=await request('/admin/jobs',{tradeDate:date,idempotencyKey:state.idempotencyKey});state.jobId=created.id;persist();
  let job=await request('/admin/jobs/'+state.jobId);
  while(job.stage!=='complete'){
    if(++steps>200||['failed','resource_exceeded'].includes(job.stage))throw Error('LOCAL_JOB_STOPPED_'+job.stage);
    const result=await request('/admin/jobs/'+state.jobId+'/step',{batchSize:25});job=result.job;
  }
  connection.sqlite.close();connection=localDatabase(databasePath);env.MARKET_DB=connection.db;
  const reader=await client.readCompatibleSnapshot('http://localhost',env.READER_KEY,date,{fetch:(url,options)=>worker.fetch(new Request(url,options),env)});
  const metadata=JSON.parse(connection.sqlite.prepare('SELECT metadata FROM quote_versions WHERE id=?').get(reader.generation).metadata);
  state={...state,status:'local-persisted-reader-verified',completedAt:new Date().toISOString(),stepsThisInvocation:steps,adapterCallsThisInvocation:adapterCalls,recordCount:reader.data.rows.length,generation:reader.generation,metadata,storage:'isolated-local-SQLite-NOT-remote-D1',remoteWrites:0,cloudDeployment:false};persist();
  console.log(JSON.stringify(state,null,2));
} finally {globalThis.fetch=originalFetch;connection.sqlite.close();}
