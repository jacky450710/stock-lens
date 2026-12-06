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
