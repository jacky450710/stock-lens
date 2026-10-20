import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
async function load(){const result=await build({entryPoints:['lib/market-readonly-inspection.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'inspection-runtime',setup(b){b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'runtime',namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const env=globalThis.__inspectEnv; export function waitUntil(){throw Error("UNEXPECTED_BACKGROUND_WORK")}',loader:'js'}));}}]});return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64')+'#'+crypto.randomUUID())}
const base={DATA_JOB_OWNER_PRIVATE:'1',PREMIUM_READONLY_INSPECT_ENABLED:'1'};const request=(dataset,extra='')=>new Request('https://source.invalid/internal/data-update?operation=inspect-readonly&dataset='+encodeURIComponent(dataset)+extra);
function db(){
 const rows=[{symbol:'2330',name:'Synthetic',market:'上市',tradeDate:'2026-10-16',date:'2026-10-16',open:100,high:102,low:99,close:101,volume:1000,turnoverValue:101000,previousClose:100,previousTradeDate:'2026-10-15',change:1,changePercent:1,source:'TWSE'}];
 const key='official-price-day:TWSE:2026-10-16',payload=JSON.stringify({market:'上市',source:'TWSE',tradeDate:'2026-10-16',rows}),statements=[];
 return {
  statements,
  prepare(sql){
   statements.push(sql);assert.match(sql,/^SELECT\b/);assert.doesNotMatch(sql,/\b(members|email_accounts|email_sessions)\b/);let args=[];
   return {
    bind(...v){args=v;return this},
    async first(){
     if(sql.includes('COUNT(*)'))return {count:sql.includes('trusted_market_snapshot_records')?0:1};
     if(sql.includes('market_snapshot_jobs'))return {payload:JSON.stringify({lastError:'WRITER_ROW_COUNT_INVALID'})};
     if(sql.includes('ORDER BY data_date'))return args[0].includes('TWSE')?{key,data_date:'2026-10-16',updated_at:1}:null;
     return args[0]===key?{payload,data_date:'2026-10-16',updated_at:1}:null;
    },
    async all(){return {results:sql.startsWith('SELECT key FROM')&&key.startsWith(args[0])?[{key}]:[]}}
   };
  }
 };
}
test('inspection default disabled and invalid methods/dates perform no D1 or external request',async()=>{const old=fetch;let calls=0;globalThis.fetch=()=>{calls++;throw Error('UNEXPECTED_FETCH')};try{globalThis.__inspectEnv={...base,PREMIUM_READONLY_INSPECT_ENABLED:'0'};const r=await load();assert.equal((await r.readonlyMarketInspection(request('inventory'))).status,503);assert.equal(calls,0);globalThis.__inspectEnv.PREMIUM_READONLY_INSPECT_ENABLED='1';const fake=db();globalThis.__inspectEnv.DB=fake;assert.equal((await r.readonlyMarketInspection(new Request('https://source.invalid',{method:'POST'}))).status,400);assert.equal((await r.readonlyMarketInspection(request('price:TPEx','&date=2999-01-01'))).status,400);assert.equal(fake.statements.length,0);assert.equal(calls,0);}finally{globalThis.fetch=old}});
test('inventory and current derived preparation are SELECT-only; no lease/spool/publish/provider traffic',async()=>{const old=fetch,fake=db();globalThis.__inspectEnv={...base,DB:fake};let calls=0;globalThis.fetch=()=>{calls++;throw Error('UNEXPECTED_PROVIDER')};try{const r=await load(),inventory=await r.readonlyMarketInspection(request('inventory'));assert.equal(inventory.status,200);const i=await inventory.json();assert.equal(i.snapshots[0].recordCount,1);assert.equal(i.consistency,'unverified');assert.equal(i.backup,false);const derived=await r.readonlyMarketInspection(request('derived:market'));assert.equal(derived.status,200,await derived.clone().text());const d=await derived.json();assert.equal(d.receivedCount,1);assert.equal(d.expectedMin,1);assert.equal(d.scope,'current-candidate-not-historical');assert.equal(d.historical.originalCount,null);assert.equal(d.persisted,false);assert(d.snapshotReads<=12);assert.equal(calls,0);assert(fake.statements.every(s=>s.startsWith('SELECT')));}finally{globalThis.fetch=old}});
test('TPEx diagnosis makes one GET, records redirect without following or exposing query values',async()=>{const old=fetch;globalThis.__inspectEnv={...base,DB:db()};let calls=0;globalThis.fetch=async(url,init)=>{calls++;assert.equal(new URL(url).hostname,'www.tpex.org.tw');assert.equal(init.redirect,'manual');assert.equal(init.method,'GET');assert.equal(init.headers['User-Agent'],'StockLensV2/2.0');assert.equal(init.headers.Referer,undefined);return new Response(null,{status:302,headers:{Location:'/errors?opaque=synthetic-private-value','Content-Type':'text/html'}})};try{const r=await load(),response=await r.readonlyMarketInspection(request('price:TPEx','&date=2026-10-19'));assert.equal(response.status,200);const text=await response.text(),d=JSON.parse(text);assert.equal(d.httpStatus,302);assert.equal(d.redirect.pathname,'/errors');assert.equal(d.followedRedirect,false);assert.equal(d.persisted,false);assert(!text.includes('synthetic-private-value'));assert.equal(calls,1);}finally{globalThis.fetch=old}});
