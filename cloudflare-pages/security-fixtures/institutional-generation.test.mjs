import test from 'node:test';
import assert from 'node:assert/strict';
import {loadRuntime} from './runtime.mjs';

globalThis.__v2env={};
const {readNasInstitutionalWith,nasHash}=await loadRuntime('lib/nas-institutional-reader.ts',true);
const {analyzeFlow}=await loadRuntime('lib/flow-analysis.ts',true);
const {screenFacts}=await loadRuntime('lib/institutional-screener.ts',true);
const {formatInstitutionalLotValue}=await loadRuntime('lib/institutional-units.ts',true);
const raw=[
 ['2026-11-20',3140948,-2598741,96312], ['2026-11-23',79698,-6239285,493938],
 ['2026-11-24',-995764,-16342,100109], ['2026-11-25',5270303,-1142814,-183239],
 ['2026-11-26',8776861,-179225,167457], ['2026-11-27',-3560695,-750000,73788],
];
const dates=raw.map(row=>row[0]),targetTradeDate=dates.at(-1),symbol='2327',market='TWSE';
const generationId='20261127T173000000000',unit='shares',meta={targetTradeDate,generationId,unit};
const days=raw.map(([date,foreign,trust,dealer])=>({date,symbol,foreign,trust,dealer,total:foreign+trust+dealer,unit}));
const encode=value=>new TextEncoder().encode(JSON.stringify(value));
const groups=['foreign','trust','dealer','total'];
const periods=[1,3,5,10,20,30,60].map(period=>({
 period,availableDays:Math.min(period,days.length),complete:period<=days.length,
 ...Object.fromEntries(groups.map(key=>[key,days.slice(-period).reduce((sum,row)=>sum+row[key],0)])),
}));
const shardName='institutional/TWSE/23.json',indexName='institutional_latest.json';

async function fixture(){
 const objects=new Map(),requested=[];
 async function signed(name,doc){
  const path='generations/'+generationId+'/'+name,body=encode(doc);
  objects.set(path,body);
  return {path,bytes:body.length,sha256:await nasHash(body)};
 }
 const stock={symbol,market,daily:days,periods};
 const shard={...meta,documentType:'institutional-shard',market,prefix:'23',count:1,stocks:[stock]};
 const shardInfo=await signed(shardName,shard),index={
  ...meta,documentType:'institutional-index',expectedDatesByMarket:{TWSE:dates},
  reportProofs:{TWSE:Object.fromEntries(dates.map(date=>[date,{rawVerified:true,source:'TWSE T86',rawHash:'0'.repeat(64)}]))},
  shards:[{...shardInfo,market,prefix:'23'}],
 };
 const indexInfo=await signed(indexName,index);
 objects.set('latest.json',encode({...meta,files:{[indexName]:indexInfo,[shardName]:shardInfo}}));
 objects.set(indexName,encode({...index,generationId:'obsolete'}));
 objects.set(shardName,encode({...shard,generationId:'obsolete'}));
 const read=async(name)=>{
  requested.push(name);
  if(!objects.has(name))throw Object.assign(Error('R2_NOT_FOUND'),{httpStatus:404});
  return objects.get(name);
 };
 return {read,objects,requested,shardInfo,shard};
}

test('2327 selects newest exchange sessions, totals integer shares and rounds only at the display boundary',async()=>{
 const f=await fixture(),stock=await readNasInstitutionalWith(f.read,symbol,'上市');
 assert.equal(stock.generationId,generationId);
 assert.deepEqual(f.requested,['latest.json','generations/'+generationId+'/'+indexName,f.shardInfo.path]);
 const flow=analyzeFlow([],[],'fixture',new Date('2026-11-27T15:00:00+08:00'),[...stock.days].reverse(),dates);
 const picks=[1,3,5].map(n=>flow.institutionalPeriods.find(p=>p.period===n));
 assert.deepEqual(picks.map(p=>formatInstitutionalLotValue(p.investors[0].net/1000)),['-3,561','10,486','9,570']);
 assert.deepEqual(picks[2].dailyRows.map(row=>row.date),dates.slice(-5));
 assert.equal(picks[2].investors[1].net,-8327666);
 const [rank]=screenFacts({generationId,quotes:[],calendar:dates,calendarByMarket:{TWSE:dates}},
  [{symbol,market,sourceGeneration:generationId,days:[...stock.days].reverse()}],5);
 assert.equal(rank.foreign,picks[2].investors[0].net);
});

test('an invalid or missing committed shard cannot fall back to a stale alias',async()=>{
 for(const missing of [false,true]){
  const f=await fixture();
  if(missing)f.objects.delete(f.shardInfo.path);
  else f.objects.set(f.shardInfo.path,encode({...f.shard,generationId:'obsolete'}));
  await assert.rejects(()=>readNasInstitutionalWith(f.read,symbol,'上市'),missing?/R2_NOT_FOUND/:/R2_HASH_MISMATCH/);
  assert(!f.requested.includes(shardName));
 }
});

async function auditedFixture(mutate=()=>{},code='3037',exchange='TWSE'){
 const objects=new Map(),requested=[],prefix=code.slice(0,2);
 const stock={symbol:code,market:exchange,daily:days.map(row=>({...row,symbol:code})),
  periods:periods.map(p=>({...p,unit,expectedDates:dates.slice(-p.period),actualDates:dates.slice(-p.period)})),
  marginEstimate:{tradeDate:targetTradeDate,loanRatio:exchange==='TWSE'?.6:.5,marginBalance:50,
   estMarginCost:125,estMaintenance:150,history:[[targetTradeDate,125,150]]}};
 const shard={...meta,documentType:'institutional-shard',market:exchange,prefix,count:1,stocks:[stock]};
 const index={...meta,generatedAt:targetTradeDate+'T09:30:00Z',documentType:'institutional-index',count:1,expectedDatesByMarket:{[exchange]:dates}};
 const institutionalAudit={status:'PASS',generationId,stocks:1,windows:7,version:1};
 mutate({index,stock,shard,institutionalAudit});
 const files={};
 async function put(name,value){
  const body=encode(value),path='generations/'+generationId+'/'+name;
  objects.set(path,body);
  return files[name]={path,bytes:body.length,sha256:await nasHash(body)};
 }
 const file=await put('institutional/'+exchange+'/'+prefix+'.json',shard);
 index.shards=[{...file,market:exchange,prefix,count:1}];
 await put(indexName,index);
 objects.set('latest.json',encode({...meta,institutionalAudit,files}));
 objects.set('nas-v036/latest.json',encode({releases:[{targetTradeDate:'2026-11-09'}]}));
 const read=async path=>{
  requested.push(path);
  if(!objects.has(path))throw Object.assign(Error('R2_NOT_FOUND'),{httpStatus:404});
  return objects.get(path);
 };
 return {objects,read,requested,stock,file};
}

test('audited publication verifies all seven share windows, stock identity and financing on both markets',async()=>{
 for(const [code,exchange,label] of [['3037','TWSE','上市'],['3324','TPEx','上櫃']]){
  const f=await auditedFixture(undefined,code,exchange);
  const data=await readNasInstitutionalWith(f.read,code,label);
  assert.equal(data.generationId,data.marginGeneration);
  assert.equal(data.marginTargetDate,data.asOf);
  assert.equal(data.windows.length,7);
  assert.deepEqual(data.marginEstimate,f.stock.marginEstimate);
  assert.equal(data.windows[1].total,periods[1].total);
  assert.equal(data.windows.at(-1).complete,false);
  assert.deepEqual(f.requested,['latest.json','generations/'+generationId+'/'+indexName,f.file.path]);
 }
});
test('missing pointer, bad hash, failed audit, wrong generation and incorrect daily/window data never reach the retired catalog',async()=>{
 for(const update of [
  ({institutionalAudit:a})=>a.status='FAIL',({institutionalAudit:a})=>a.generationId='old',
  ({stock})=>stock.periods[0].foreign++,({stock})=>stock.periods[2].expectedDates=[],
  ({stock})=>stock.daily[0].trust++,({shard})=>shard.generationId='old','pointer','shard','hash'
 ]){
  const f=await auditedFixture(typeof update==='function'?update:undefined);
  if(update==='pointer')f.objects.delete('latest.json');
  if(update==='shard')f.objects.delete(f.file.path);
  if(update==='hash')f.objects.set(f.file.path,encode({}));
  await assert.rejects(()=>readNasInstitutionalWith(f.read,'3037','上市'),/NAS_INSTITUTIONAL|R2_/);
  assert(!f.requested.some(path=>path.startsWith('nas-v036/')));
 }
});
test('summary, secondary and paged history use the same 3037 release without a second reader or external reconciliation',async()=>{
 const f=await auditedFixture();
 globalThis.__v2env.STOCK_LENS_R2={async get(path){
  const body=await f.read(path);
  return {body:new Response(body).body,size:body.length};
 }};
 const {pagesStockResource}=await loadRuntime('lib/market-reader-source.ts',true);
 const {loadInstitutionalHistory}=await loadRuntime('lib/institutional-history-client.ts',true);
 const original=globalThis.fetch;let external=0;
 globalThis.fetch=async()=>{external++;throw Error('UNEXPECTED_REQUEST');};
 try{
  const call=async(resource,query='')=>(await pagesStockResource(resource,'3037',new URLSearchParams(query))).data;
  const full=await call('institutional'),secondary=await call('secondary','dataset=institutional');
  assert.deepEqual(full.history.days,secondary.institutionalHistory);
  assert.deepEqual(full.marginEstimate,secondary.marginEstimate);
  assert.equal(full.data.date,secondary.institutionalDataDate);
  assert.equal(full.data.foreignNet,days.at(-1).foreign/1000);
  assert.equal(full.generationId,secondary.datasets.institutional.value.generationId);
  assert.equal(full.generationId,secondary.marginGeneration);
  const page=await call('institutional','dates='+dates.slice(0,2).join(','));
  assert.deepEqual(page.history.days,full.history.days.slice(0,2));
  const state=await loadInstitutionalHistory('3037',targetTradeDate,new AbortController().signal,()=>{},
   async url=>Response.json(await call('institutional',url.split('?')[1])));
  assert.equal(state.pages,1);
  assert.deepEqual(state.days,full.history.days);
  assert.equal(f.requested.length,12);
  assert.equal(external,0);
  await assert.rejects(()=>call('institutional','before=&dates='+targetTradeDate),/REQUEST_INVALID/);
  f.objects.delete(f.file.path);
  await assert.rejects(()=>call('institutional'),/R2_NOT_FOUND/);
  await assert.rejects(()=>call('secondary','dataset=institutional'),/R2_NOT_FOUND/);
  assert.equal(external,0);
 }finally{globalThis.fetch=original;delete globalThis.__v2env.STOCK_LENS_R2;}
});

test('a same-day republish clears stale estimates and history even if the new publication has gaps',async()=>{
 const {sharedStockInstitutional}=await loadRuntime('lib/shared-stock-institutional.ts',true);
 const snapshot={quotes:[{symbol,market}],generationId:'newer',calendarByMarket:{TWSE:dates}};
 const original={id:symbol,market:'上市',institutionalGeneration:'early',marginGeneration:'early',marginEstimate:{tradeDate:targetTradeDate}};
 const replaced=sharedStockInstitutional(original,symbol,snapshot,[{symbol,market,sourceGeneration:'newer',days}]);
 assert.equal(replaced.marginEstimate,undefined);
 assert.equal(replaced.resolvedInstitutionalData.value.generationId,'newer');
 const {loadInstitutionalHistory}=await loadRuntime('lib/institutional-history-client.ts',true);
 const load=(generationId,history)=>loadInstitutionalHistory(symbol,targetTradeDate,new AbortController().signal,()=>{},
  async()=>Response.json({generationId,history:{generationId,symbol,market:'上市',through:targetTradeDate,calendarVerified:true,
   calendarDates:dates,days:[],pageDates:[targetTradeDate],publicationComplete:true,
   retainedDays:history.map(row=>({...row,id:symbol,market:'上市',source:'NAS'}))}}));
 await load('early',days);
 const latest=await load('newer',days.slice(1));
 assert.deepEqual(latest.missingDates,[dates[0]]);
 assert.equal(latest.pages,1);
});
