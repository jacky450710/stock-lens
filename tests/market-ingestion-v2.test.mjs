import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import {loadTS} from './load-ts.mjs';
const {createMarketIngestion,LATEST_MARKET_KEY,stageKey}=await loadTS('lib/market-ingestion-v2.ts');
const date='2026-09-30',prior='2026-09-29';
function sourceRows(source,d=date){return Array.from({length:101},(_,i)=>({symbol:String((source==='TWSE'?2000:4000)+i),name:`fixture ${i}`,tradeDate:d,open:100,high:102,low:99,close:101,previousClose:100,change:1,changePercent:1,volume:1000,turnoverValue:101000,source:'isolated fixture',raw:{}}))}
function storage(){
 const sql=new DatabaseSync(':memory:');sql.exec('CREATE TABLE data_snapshots(key TEXT PRIMARY KEY,payload TEXT,data_date TEXT,updated_at INTEGER);CREATE TABLE data_snapshot_chunks(key TEXT,chunk_index INTEGER,payload TEXT,PRIMARY KEY(key,chunk_index));');
 let failPointer=null;
 const DB={prepare(query){let args=[];return {bind(...a){args=a;return this},async first(){return sql.prepare(query).get(...args)||null},async all(){return {results:sql.prepare(query).all(...args)}},async run(){if(query.startsWith('INSERT INTO data_snapshots')&&args[0]===failPointer)throw Error('injected transaction failure');const r=sql.prepare(query).run(...args);return {meta:{changes:Number(r.changes)}}}}},async batch(statements){sql.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());sql.exec('COMMIT');return results}catch(e){sql.exec('ROLLBACK');throw e}}};
 const compiled=ts.transpileModule(readFileSync('lib/server-snapshot.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports={};vm.runInNewContext(compiled,{exports,require:()=>({env:{DB}}),crypto:webcrypto,console,Date,JSON,Number,Error});
 return {...exports,sql,failAt:key=>{failPointer=key}};
}
function setup(overrides={}){
 const snapshots=new Map([[LATEST_MARKET_KEY,{dataDate:prior,data:{dataDate:prior}}],...['flow','heatmap','star'].map(key=>[key,{dataDate:prior,data:{date:prior}}])]);
 let calls=0,locked=false,commits=0,after=0;const states=[];
 const deps={read:async key=>snapshots.get(key),write:async(key,data,dataDate)=>{states.push(data.status);snapshots.set(key,{data:structuredClone(data),dataDate})},
 acquire:async(source,d)=>{calls++;return sourceRows(source,d)},lock:async()=>{if(locked)return false;locked=true;return true},unlock:async()=>{locked=false},
 project:async d=>['flow','heatmap','star'].map(key=>({key,dataDate:d,data:{date:d}})),
 promote:async entries=>{commits++;for(const e of entries)snapshots.set(e.key,{data:e.data,dataDate:e.dataDate})},afterPromotion:async()=>{after++},now:()=>Date.parse('2026-09-30T10:00:00Z'),...overrides};
 return {engine:createMarketIngestion(deps),deps,snapshots,states,counts:()=>({calls,commits,after})};
}
test('complete sources stage FETCHED/COMPLETE then publish all consumers at one date',async()=>{const s=setup();const result=await s.engine.runDailyMarketIngestion(date);assert.equal(result.status,'PROMOTED');assert.deepEqual(s.states,['FETCHED','COMPLETE']);for(const key of [LATEST_MARKET_KEY,'flow','heatmap','star'])assert.equal(s.snapshots.get(key).dataDate,date);assert.equal(s.snapshots.get(stageKey(date)).data.status,'PROMOTED');assert.equal(s.counts().after,1)});
test('partial source failure preserves all previous canonical snapshots',async()=>{const s=setup({acquire:async(source,d)=>{if(source==='TPEx')throw Error('HTTP 302 /errors');return sourceRows(source,d)}});const r=await s.engine.runDailyMarketIngestion(date);assert.equal(r.status,'WAITING_UPSTREAM');assert.equal(s.counts().commits,0);for(const key of [LATEST_MARKET_KEY,'flow','heatmap','star'])assert.equal(s.snapshots.get(key).dataDate,prior);assert.equal(s.snapshots.get(stageKey(date)).data.sources[1].status,'INVALID')});
test('response date mismatch, duplicates and invalid OHLC never promote',async()=>{for(const issue of ['date','duplicate','ohlc']){const s=setup({acquire:async(source,d)=>{const rows=sourceRows(source,issue==='date'?prior:d);if(issue==='duplicate')rows[1].symbol=rows[0].symbol;if(issue==='ohlc')rows[1].high=1;return rows}});assert.equal((await s.engine.runDailyMarketIngestion(date)).status,'WAITING_UPSTREAM');assert.equal(s.counts().commits,0)}});
test('rerun is idempotent; concurrent same-date requests share a single ingestion',async()=>{const s=setup();const a=s.engine.runDailyMarketIngestion(date),b=s.engine.runDailyMarketIngestion(date);assert.equal(a,b);await Promise.all([a,b]);assert.deepEqual(s.counts(),{calls:2,commits:1,after:1});assert.equal((await s.engine.runDailyMarketIngestion(date)).status,'UNCHANGED');assert.equal(s.counts().calls,2)});
test('failed acquisition cooldown avoids another API call on sequential page refresh',async()=>{let calls=0;const s=setup({acquire:async()=>{calls++;return []}});await s.engine.runDailyMarketIngestion(date);assert.equal((await s.engine.runDailyMarketIngestion(date)).status,'RETRY_WAIT');assert.equal(calls,2)});
test('dependent projection failure does not write pointers or capture trading date',async()=>{const s=setup({project:async()=>{throw Error('projection failed')}});assert.equal((await s.engine.runDailyMarketIngestion(date)).status,'PROMOTION_FAILED');assert.deepEqual(s.counts(),{calls:2,commits:0,after:0});assert.equal(s.snapshots.get('heatmap').dataDate,prior)});
test('D1 multi-snapshot transaction rolls back every pointer on one write failure',async()=>{const s=storage();for(const key of ['flow','heatmap','star',LATEST_MARKET_KEY])await s.writeSnapshot(key,{date:prior},prior);assert.equal(await s.acquireMarketLease('owner'),true);const entries=['flow','heatmap','star',LATEST_MARKET_KEY].map(key=>({key,data:{date,rows:Array(18000).fill('真實格式 fixture')},dataDate:date}));s.failAt('star');await assert.rejects(s.writeMarketSnapshotBatch(entries,'owner',date));for(const key of entries.map(e=>e.key))assert.equal((await s.readSnapshot(key)).dataDate,prior);s.failAt(null);await s.writeMarketSnapshotBatch(entries,'owner',date);for(const key of entries.map(e=>e.key)){const read=await s.readSnapshot(key);assert.equal(read.dataDate,date);assert.ok(read.chunkCount>1)}await s.releaseMarketLease('owner')});
test('D1 cross-isolate lease rejects competing owner and cannot publish after lease lost',async()=>{const s=storage();assert.equal(await s.acquireMarketLease('a'),true);assert.equal(await s.acquireMarketLease('b'),false);await assert.rejects(s.writeMarketSnapshotBatch([{key:'flow',data:{date},dataDate:date}],'b',date));assert.equal(await s.readSnapshot('flow'),null);await s.releaseMarketLease('b');assert.equal(await s.acquireMarketLease('b'),false);await s.releaseMarketLease('a');assert.equal(await s.acquireMarketLease('b'),true)});
test('never regress latest canonical date or request future day',async()=>{const s=setup();await assert.rejects(s.engine.runDailyMarketIngestion('2099-01-01'));s.snapshots.set(LATEST_MARKET_KEY,{dataDate:'2026-10-01',data:{}});assert.equal((await s.engine.runDailyMarketIngestion(date)).status,'UNCHANGED');assert.equal(s.counts().calls,0)});
const {buildDailyMarketProjections,FLOW_KEY,HEATMAP_KEY,STAR_KEY}=await loadTS('lib/market-ingestion-projections.ts');
test('real derived builders use identical price date and preserve old institutional frame dates',()=>{
 const rows=[...sourceRows('TWSE'),...sourceRows('TPEx')].map(r=>({...r,id:r.symbol,market:'上市',changePct:r.changePercent,turnover:r.turnoverValue,foreign:10,trust:5,dealer:1,total:16,industry:'其他',segment:'測試',classificationConfidence:'High'}));
 const flow={rows,marketDate:date,date,institutionalDate:date,tpexDate:date,fetchedAt:'2026-09-30T10:00:00Z',count:rows.length};
 const priorStar={data:{historyComplete:true,sectorFrames:[{date:prior,kind:'total',sectors:[]}],rows:[{id:'2330'}],replay:[{date:prior,rows:[]}]}};
 const entries=buildDailyMarketProjections(date,flow,priorStar,null);
 for(const e of entries)assert.equal(e.dataDate,date);
 assert.equal(entries.find(e=>e.key===FLOW_KEY).data.date,date);
 assert.equal(entries.find(e=>e.key===HEATMAP_KEY).data.dataDate,date);
 const star=entries.find(e=>e.key===STAR_KEY).data;assert.equal(star.date,date);assert.ok(star.sectorFrames.some(f=>f.date===date));assert.ok(star.sectorFrames.some(f=>f.date===prior));
 const mismatched=buildDailyMarketProjections(date,{...flow,institutionalDate:prior,tpexDate:prior},priorStar,null).find(e=>e.key===STAR_KEY).data;
 assert.equal(mismatched.institutionalDate,prior);assert.equal(mismatched.status,'institutional_data_pending');assert.ok(mismatched.sectorFrames.every(f=>f.date===prior));
 assert.throws(()=>buildDailyMarketProjections(date,{...flow,marketDate:prior},priorStar,null));
});
const {fetchTpexOfficialDailyClose:fetchTpexDailyClose}=await loadTS('lib/tpex-official-acquisition.ts');
test('TPEx acquisition immediately falls through HTTP/error/date failures to official CSV',async()=>{
 const original=globalThis.fetch,urls=[];
 try{
  globalThis.fetch=async url=>{urls.push(String(url));if(String(url).includes('/openapi/'))return new Response('',{status:429});if(String(url).includes('o=htm'))return new Response('',{status:302,headers:{location:'https://www.tpex.org.tw/errors'}});
   const header='資料日期,代號,名稱,收盤,漲跌,開盤,最高,最低,成交股數,成交金額';
   return new Response([header,...sourceRows('TPEx').map(r=>`115/09/30,${r.symbol},${r.name},101,1,100,102,99,1000,101000`)].join('\n'),{status:200,headers:{'content-type':'text/csv'}});
  };
  const attempts=[],rows=await fetchTpexDailyClose(date,s=>attempts.push(s));assert.equal(rows.length,101);assert.equal(urls.length,3);assert.ok(urls[1].includes('d=115%2F09%2F30'));assert.ok(attempts.some(s=>s.includes('429')));assert.ok(rows.every(r=>r.tradeDate===date));
 }finally{globalThis.fetch=original}
});
const {stagingEligibility,validateTargetDate}=await loadTS('lib/market-ingestion-v2.ts');
function savedStage(){return {dataDate:date,data:{requestedDate:date,status:'COMPLETE',checkedAt:date,sources:['TWSE','TPEx'].map(source=>({source,requestedDate:date,responseDate:date,rowCount:101,uniqueSymbols:101,normalizedRows:sourceRows(source),status:'COMPLETE',errors:[],attempts:[],fetchedAt:date}))}}}
test('historical target diagnostic validates stored manifest on the following day',()=>{
 assert.equal(validateTargetDate(date,Date.parse('2026-10-01T00:00:00Z')),date);
 assert.deepEqual(stagingEligibility(date,savedStage()),{eligible:true,errors:[]});
 const s=savedStage();s.data.sources[1].rowCount=30;
 assert.ok(stagingEligibility(date,s).errors.includes('TPEx:MANIFEST_COUNT_MISMATCH'));
});
test('stored staging promotion never acquires; pointer readback and rerun do not rebuild',async()=>{
 let projects=0;const s=setup({acquire:async()=>{throw Error('MUST NOT FETCH')},project:async(d,_s,_c,storedOnly)=>{assert.equal(storedOnly,true);projects++;return ['flow','heatmap','star'].map(key=>({key,dataDate:d,data:{date:d}}))}});
 s.snapshots.set(stageKey(date),savedStage());
 assert.equal((await s.engine.resumeStagedMarketPromotion(date)).status,'PROMOTED');
 const pointer=s.snapshots.get(LATEST_MARKET_KEY);assert.equal(pointer.dataDate,date);assert.equal(s.snapshots.get(pointer.data.canonicalKey).data.records.length,202);
 for(const key of ['flow','heatmap','star'])assert.equal(s.snapshots.get(key).dataDate,date);
 assert.equal((await s.engine.resumeStagedMarketPromotion(date)).status,'UNCHANGED');assert.equal(projects,1);assert.equal(s.counts().calls,0);assert.equal(s.counts().commits,1);
});
test('invalid or absent staged recovery rejects without acquisition or writes',async()=>{
 const s=setup();assert.equal((await s.engine.resumeStagedMarketPromotion(date)).status,'PROMOTION_REJECTED');
 const stage=savedStage();stage.data.sources[1].normalizedRows[0].tradeDate=prior;s.snapshots.set(stageKey(date),stage);
 assert.equal((await s.engine.resumeStagedMarketPromotion(date)).status,'PROMOTION_REJECTED');assert.equal(s.counts().calls,0);assert.equal(s.counts().commits,0);
});
