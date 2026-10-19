import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {runtime,loadRuntime} from './v2-runtime.mjs';

const BASE='762c086ecd193272fe8a6cb5409e1650d1fe2aec';
const savedV20='a4c2f91e4b4a656db2b9d9d6ee8ffc6f3085bf9b';
const previous=path=>execFileSync('git',['show',BASE+':'+path],{encoding:'utf8'});
const files=path=>readdirSync(path,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(path+'/'+e.name):[path+'/'+e.name]);

test('retain exact existing Site, D1 schema, member UI, provider and signed Source configuration contracts',()=>{
 for(const path of ['.openai/hosting.json','db/index.ts','db/schema.ts','lib/fundamental-read-transport.ts','lib/heatmap-read-transport.ts','lib/server-fugle-60m.ts','lib/fugle-60m.ts','lib/intraday-source-policy.ts','lib/server-snapshot.ts','lib/cdp-resonance.ts',...files('drizzle-v2'),...files('components/member')])assert.equal(readFileSync(path,'utf8'),previous(path),path);
 const hosting=JSON.parse(readFileSync('.openai/hosting.json'));
 assert.equal(hosting.project_id,'appgprj_6ac832f53dc48191aba115ae4ad6a064');assert.equal(hosting.d1,'DB');
 const identity=readFileSync('lib/deployment-identity.ts','utf8');assert.match(identity,/'premium-locked' as const/);assert(!identity.includes('premium-locked-v2'));
 assert(!readFileSync('lib/locked-request-access.ts','utf8').includes('v2CapabilityDenied'));
});

test('core existing membership algorithms and SQL remain identical apart from configuration admission',async()=>{
 const legacy=previous('lib/membership.ts'),current=readFileSync('lib/membership.ts','utf8');
 const sql=source=>[...source.matchAll(/\.prepare\((['"])(.*?)\1\)/g)].map(m=>m[2]);assert.deepEqual(sql(current),sql(legacy));
 // Normalized esbuild output makes the comparison independent of TS type syntax.
 const oldBuild=await build({stdin:{contents:legacy,resolveDir:resolve('lib'),sourcefile:'membership.ts',loader:'ts'},bundle:false,write:false,format:'esm',platform:'node'});
 const newBuild=await build({entryPoints:['lib/membership.ts'],bundle:false,write:false,format:'esm',platform:'node'});
 function body(source,name){const start=source.indexOf('function '+name+'(');assert(start>=0,name);let level=0,opened=false,end=start;for(;end<source.length;end++){if(source[end]==='{'){level++;opened=true;}if(source[end]==='}'&&--level===0&&opened)break;}return source.slice(start,end+1).replace(/\s*assertSiteConfiguration\(\);/g,'');}
 for(const name of ['digest','passwordHash','memberState','readMember','finishAnalysis','createAccount','createSession','login','logout','requireAdmin'])assert.equal(body(newBuild.outputFiles[0].text,name),body(oldBuild.outputFiles[0].text,name),name);
});

test('existing ledger UUID, password, host-only session, history and remaining quota survive the code upgrade',async()=>{
 const db=runtime();let calls=0;const originalFetch=globalThis.fetch;
 globalThis.fetch=async()=>{calls++;throw Error('NO_REAL_UPSTREAM_IN_TEST');};
 try{
  // Run the actual old implementation against one isolated synthetic ledger.
  const built=await build({stdin:{contents:previous('lib/membership.ts'),resolveDir:resolve('lib'),sourcefile:'membership.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'synthetic-db',setup(b){b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'synthetic'}));b.onLoad({filter:/.*/,namespace:'synthetic'},()=>({contents:'export const env=globalThis.__v2env;',loader:'js'}));}}]});
  const old=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
  const account=await old.createAccount('existing@synthetic.invalid','synthetic existing password');
  await old.finishAnalysis(account.id,'2330','2026-10-16');
  const cookie=(await old.createSession(account.id)).split(';')[0];
  const before={accounts:db.prepare('SELECT * FROM email_accounts').all(),claims:db.prepare('SELECT * FROM member_analyses').all(),history:db.prepare('SELECT * FROM analysis_history').all()};
  const auth=await loadRuntime('app/api/member/route.ts'),current=await loadRuntime('lib/membership.ts');
  const request=new Request('https://locked.synthetic.invalid/api/member',{headers:{cookie}});
  const response=await auth.GET(request);assert.equal(response.status,200);
  const model=await response.json();assert.equal(model.member.id,account.id);assert.equal(model.member.remaining,4);
  assert.deepEqual(db.prepare('SELECT * FROM email_accounts').all(),before.accounts);
  assert.deepEqual(db.prepare('SELECT * FROM member_analyses').all(),before.claims);
  assert.deepEqual(db.prepare('SELECT * FROM analysis_history').all(),before.history);
  const loggedIn=await current.login(account.email,'synthetic existing password');assert.equal(loggedIn.id,account.id);assert.equal(loggedIn.remaining,4);
  await current.finishAnalysis(account.id,'2330','2026-10-16');assert.equal((await current.readMember(account.id)).remaining,4);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM members').get().n,1);assert.equal(calls,0);
 }finally{globalThis.fetch=originalFetch;db.close();}
});

test('integrated UI is compatible with saved v20 while retaining later explicit intraday error handling',()=>{
 for(const path of ['components/stock/market-heatmap.tsx','components/stock/candle-chart.tsx','components/stock/resonance-chart.tsx','components/stock/cdp-hour-summary.tsx','lib/cdp-hour-summary.ts','lib/intraday-chart-presentation.ts'])assert.equal(readFileSync(path,'utf8'),execFileSync('git',['show',savedV20+':'+path],{encoding:'utf8'}),path);
 const home=readFileSync('components/stock/stock-home.tsx','utf8'),f1=readFileSync('preview/midnight-f1.tsx','utf8');
 assert.match(home,/intradayErrorMessage/);assert.match(f1,/intradayErrorMessage/);assert.match(f1,/CdpHourSummaryCard/);
 assert(!readFileSync('components/stock/market-heatmap.tsx','utf8').includes('heatmap-picked'));
});
