// Real test Worker only; never calls Sites, Yahoo, Fugle or member services.
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {TARGET,canonical,sha,validateContext} from './ci-release-core.mjs';
export function selectAcceptanceDate(session,date,now=Date.now()){
 const target=date||session.candidateDate;
 if(!session.canCheckDaily)throw Error('OFFICIAL_CHECK_WINDOW_NOT_OPEN');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(target)||new Date(target+'T00:00:00Z').toISOString().slice(0,10)!==target||target>session.candidateDate||Date.parse(session.calendarDate)-Date.parse(target)>20*86400000||[0,6].includes(new Date(target+'T00:00:00Z').getUTCDay()))throw Error('BOUNDED_OFFICIAL_DATE_REQUIRED');
 return target;
}
export async function drainDataset({dataset,date,call,now=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),deadline=Date.now()+170*60000,pacer={lastPost:0}}){
 const post=async()=>{
  const delay=Math.max(0,31000-(now()-pacer.lastPost));if(now()+delay>=deadline)throw Error('ACCEPTANCE_DEADLINE');
  if(delay)await sleep(delay);pacer.lastPost=now();return call('updater','POST','/update/run',{dataset,date});
 };
 for(let step=0;step<140;step++){
  if(now()>=deadline)throw Error('ACCEPTANCE_DEADLINE');
  const r=await post(),status=r.status??r.job?.stage;
  if(['published','complete'].includes(status)){
   const repeat=await post();
   if(repeat.steps!==0||!['published','complete'].includes(repeat.status??repeat.job?.stage))throw Error('REMOTE_IDEMPOTENCY_NOT_CONFIRMED');
   return {dataset,date,steps:step+1,idempotentRepeatSteps:0};
  }
  if(r.steps!==1||['failed','resource_exceeded','waiting-source-cooldown','source-or-job-error'].includes(status))throw Error('UPDATE_NOT_PROGRESSING_STOP');
 }
 throw Error('ACCEPTANCE_STEP_LIMIT');
}
export async function readDataset({date,call}){
 let cursor=0,generation='',root='',chain='0'.repeat(64),count=0,total=0;
 for(let pageIndex=0;pageIndex<64;pageIndex++){
  const path='/v1/dataset?'+new URLSearchParams({dataset:'TWSE:institutional',date,cursor:String(cursor),...(generation?{generation}:{})});
  const p=await call('reader','GET',path);
  if(p.protocol!=='stock-lens-dataset-reader-v1'||p.dataset!=='TWSE:institutional'||p.dataDate!==date||p.cursor!==count||p.metadata?.completeness!=='partial'||!Array.isArray(p.records)||p.records.length<1||p.records.length>100)throw Error('T86_READER_SCOPE_INVALID');
  if(!generation){generation=p.generation;root=p.rootHash;total=p.recordCount;}
  if(p.generation!==generation||p.rootHash!==root||p.recordCount!==total||total<1||total>5000)throw Error('T86_READER_VERSION_INVALID');
  for(const r of p.records){if(r.ordinal!==count++||sha(canonical(r.row))!==r.sha256)throw Error('T86_READER_ROW_INVALID');chain=sha(chain+':'+r.sha256);}
  if(p.nextCursor===null){if(count!==total||chain!==root)throw Error('T86_READER_ROOT_INVALID');return {dataset:'TWSE:institutional',date,generation,count,rootHash:root,completeness:p.metadata.completeness};}
  if(p.nextCursor!==count||count>=total)throw Error('T86_READER_CURSOR_INVALID');cursor=count;
 }
 throw Error('T86_READER_PAGE_LIMIT');
}
export async function main(){
 const context=validateContext(process.env),service=resolve(import.meta.dirname,'..'),local=resolve(service,'.local/ci-release');
 const deployment=JSON.parse(readFileSync(resolve(local,'deployed.json'),'utf8'));
 if(deployment.sha!==context.sha||deployment.runId!==context.runId)throw Error('ACTUAL_TEST_DEPLOYMENT_REQUIRED');
 const keys={reader:process.env.CI_MARKET_READER_KEY,updater:process.env.CI_MARKET_UPDATER_KEY};
 if(Object.values(keys).some(k=>!/^[\x21-\x7e]{32,256}$/.test(k||''))||keys.reader===keys.updater)throw Error('DISTINCT_TEST_ROLE_KEYS_REQUIRED');
 await build({stdin:{contents:"export {signedHeaders,readCompatibleSnapshot} from './src/client.ts'; export {marketSession} from '../lib/market-session.ts';",resolveDir:service},bundle:true,format:'esm',platform:'node',outfile:resolve(local,'client.mjs'),tsconfig:resolve(service,'tsconfig.json')});
 const client=await import(pathToFileURL(resolve(local,'client.mjs')));
 const date=selectAcceptanceDate(client.marketSession(),process.env.TRADE_DATE);
 const transport=async(input,init={})=>{
  const url=new URL(input);if(url.origin!==TARGET.origin)throw Error('TEST_ORIGIN_REFUSED');
  return fetch(url,{...init,redirect:'error',signal:AbortSignal.timeout(20000)});
 };
 const call=async(role,method,path,data)=>{
  const body=data?canonical(data):'',res=await transport(new URL(path,TARGET.origin),{method,headers:await client.signedHeaders(keys[role],role==='reader'?'ci-reader':'ci-updater',method,path,body),...(body?{body}:{})});
  const text=await res.text();if(text.length>2*1024*1024)throw Error('READER_RESPONSE_LIMIT');
  let value;try{value=JSON.parse(text);}catch{throw Error('TEST_READER_JSON_INVALID');}
  if(!res.ok){const error=Error(/^[A-Z0-9_]{1,100}$/.test(value.error||'')?value.error:'TEST_WORKER_HTTP_ERROR');error.diagnostic={stage:'real-test-update',httpStatus:res.status};throw error;}return value;
 };
 const anon=await transport(new URL('/v1/snapshot',TARGET.origin));await anon.body?.cancel();if(anon.status!==401)throw Error('ANONYMOUS_READER_NOT_REJECTED');
 const path='/update/run',body='{}',denied=await transport(new URL(path,TARGET.origin),{method:'POST',body,headers:await client.signedHeaders(keys.reader,'ci-reader','POST',path,body)});await denied.body?.cancel();if(denied.status!==401)throw Error('READER_UPDATE_NOT_REJECTED');
 await call('reader','GET','/v1/update-status'); // prove Reader credential before any update
 const rows=[],pacer={lastPost:0},deadline=Date.now()+170*60000;
 for(const dataset of ['TWSE:price','TWSE:institutional']){
  const result=await drainDataset({dataset,date,call,pacer,deadline});
  if(dataset==='TWSE:price'){
   let pages=0;const snapshot=await client.readCompatibleSnapshot(TARGET.origin,keys.reader,date,{role:'ci-reader',fetch:async(...a)=>{if(++pages>64)throw Error('TWSE_READER_PAGE_LIMIT');return transport(...a);}});
   if(snapshot.dataDate!==date||snapshot.data.completeness!=='partial')throw Error('TWSE_READER_SCOPE_INVALID');
   rows.push({...result,generation:snapshot.generation,count:snapshot.data.rows.length,rootHash:snapshot.rootHash,completeness:'partial',pages});
  }else rows.push({...result,...await readDataset({date,call})});
  console.log(JSON.stringify({stage:'real-official-test-readback',...rows.at(-1)}));
 }
 const report={protocol:'stock-lens-ci-acceptance-v1',...context,origin:TARGET.origin,workerVersion:deployment.workerVersion,rows,cron:'disabled',sitesChanged:false,tenTradingDayAcceptance:'not-certified'};
 writeFileSync(resolve(local,'acceptance.json'),JSON.stringify(report),{mode:0o600});
 if(process.env.GITHUB_STEP_SUMMARY)writeFileSync(process.env.GITHUB_STEP_SUMMARY,'## Independent test readback\n\n'+rows.map(r=>`${r.dataset}: ${r.date}, ${r.count} records, partial, root ${r.rootHash}`).join('\n\n')+'\n\nCron disabled. Sites unchanged. Ten trading days not certified.\n',{flag:'a'});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(JSON.stringify({errorCode:/^[A-Z0-9_]{1,100}$/.test(e.message)?e.message:'CI_ACCEPTANCE_STOPPED',diagnostic:e.diagnostic??null,stop:true,retry:false}));process.exitCode=1;});
