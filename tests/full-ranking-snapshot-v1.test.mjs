import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {webcrypto} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import {fullRankingSnapshotV1,validFullRankingSnapshotV1,FULL_RANKING_SNAPSHOT_KEY}
  from '../lib/full-ranking-snapshot-v1.ts';
import * as fullSchema from '../lib/full-ranking-snapshot-v1.ts';
import {fullRankingDiagnostic} from '../lib/full-ranking-diagnostic.ts';
import {matchingRankingDates} from '../lib/anomaly-ranking-cache-guard.ts';
import {calculateAnomalyIntelligenceV1} from '../lib/anomaly-intelligence-v1.ts';
import {buildAnomalyRankingV1} from '../lib/anomaly-intelligence-ranking-v1.ts';
import {canonicalMarketRecord} from '../lib/canonical-market.ts';
import * as outcomeMath from '../lib/signal-history-outcome-v1b.ts';

const date='2026-09-24';
function calculatedControl(direction,id,name){
 const amount=direction==='buy'?100000:-100000;
 const daily={id,name,tradeDate:date,foreign:amount*.7,trust:amount*.2,dealer:amount*.1,total:amount};
 const price=canonicalMarketRecord({symbol:id,name,tradeDate:date,close:100,previousClose:99,
   change:1,turnoverValue:100000000,source:'fixture'}, {symbol:id,tradeDate:date});
 const row=calculateAnomalyIntelligenceV1({tradeDate:date,institutionalDataDate:date,dailyRows:[daily]},[price],null)[0];
 return {row,price};
}
const buy=calculatedControl('buy','3293','鈊象');
const sell=calculatedControl('sell','4771','望隼');
const buys=[buy.row,...Array.from({length:758},(_,i)=>({...buy.row,symbol:String(4000+i),name:`買方${i}`}))];
const sells=[sell.row,...Array.from({length:1030},(_,i)=>({...sell.row,symbol:String(6000+i),name:`賣方${i}`}))];
const prices=[...buys.map(row=>({...buy.price,symbol:row.symbol,name:row.name})),
  ...sells.map(row=>({...sell.price,symbol:row.symbol,name:row.name}))];
const result=buildAnomalyRankingV1({institutionalDataDate:date,priceDataDate:date,
  institutionalSource:'institutional-ranking:canonical-daily:v1.dailyRows',etfSource:'UNVERIFIED',
  rows:[...buys,...sells]},prices,date);

function inMemoryD1(){
 const sql=new DatabaseSync(':memory:');
 sql.exec('CREATE TABLE data_snapshots (key TEXT PRIMARY KEY,payload TEXT,data_date TEXT,updated_at INTEGER);'
   +'CREATE TABLE data_snapshot_chunks (key TEXT,chunk_index INTEGER,payload TEXT);');
 const DB={
   prepare(query){let args=[];return {
     bind(...values){args=values;return this},
     first(){return sql.prepare(query).get(...args)??null},
     all(){return {results:sql.prepare(query).all(...args)}},
     run(){return sql.prepare(query).run(...args)},
   }},
   async batch(statements){return statements.map(statement=>statement.run())},
 };
 const source=readFileSync(new URL('../lib/server-snapshot.ts',import.meta.url),'utf8');
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,
   target:ts.ScriptTarget.ES2022}}).outputText;
 const exports={};
 vm.runInNewContext(compiled,{exports,require:(name)=>{
   if(name==='cloudflare:workers')return {env:{DB}};
   throw Error(`Unexpected import: ${name}`);
 },crypto:webcrypto,console,Date,JSON,Number,Error});
 return {sql,...exports};
}

function loadLedger(snapshot){
 const source=readFileSync(new URL('../lib/signal-history-ledger-v1a.ts',import.meta.url),'utf8');
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,
   target:ts.ScriptTarget.ES2022}}).outputText;
 const exports={};
 vm.runInNewContext(compiled,{exports,require:(name)=>{
   if(name==='./server-snapshot.ts')return snapshot;
   if(name==='./full-ranking-snapshot-v1.ts')return fullSchema;
   throw Error(`Unexpected import: ${name}`);
 },Date,JSON,Set,Error});
 return exports;
}
function loadReader(snapshot,readIntelligence,ledger){
 const source=readFileSync(new URL('../lib/anomaly-intelligence-ranking-reader.ts',import.meta.url),'utf8');
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,
   target:ts.ScriptTarget.ES2022}}).outputText;
 const modules={
   './market-themes.ts':{CLASSIFICATION_VERSION:'test'},
   './canonical-market.ts':{MARKET_RECORD_VERSION:'test'},
   './server-snapshot.ts':snapshot,
   './anomaly-intelligence-reader.ts':{readAnomalyIntelligenceV1:readIntelligence},
   './anomaly-intelligence-ranking-v1.ts':{buildAnomalyRankingV1},
   './anomaly-ranking-cache-guard.ts':{matchingRankingDates},
   './full-ranking-snapshot-v1.ts':fullSchema,
   './signal-history-ledger-v1a.ts':ledger,
   './signal-history-outcome-reader.ts':{matureSignalOutcomesV1B:async()=>[]},
 };
 const exports={};
 vm.runInNewContext(compiled,{exports,require:(name)=>{
   if(!(name in modules))throw Error(`Unexpected import: ${name}`);
   return modules[name];
 },performance,Error,Promise,console});
 return exports;
}
function loadOutcomes(snapshot,ledger){
 const source=readFileSync(new URL('../lib/signal-history-outcome-reader.ts',import.meta.url),'utf8');
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,
  target:ts.ScriptTarget.ES2022}}).outputText,exports={};
 const modules={
  './market-themes.ts':{CLASSIFICATION_VERSION:'test'},
  './canonical-market.ts':{MARKET_RECORD_VERSION:'test'},
  './server-snapshot.ts':snapshot,
  './signal-history-ledger-v1a.ts':ledger,
  './signal-history-outcome-v1b.ts':outcomeMath,
 };
 vm.runInNewContext(compiled,{exports,require:name=>{
  if(!(name in modules))throw Error(`Unexpected import: ${name}`);return modules[name]
 },Date,JSON,Set,Error,console});return exports;
}

test('full pre-projection Phase 10B cohort survives real chunk writer/read path',async()=>{
 const full=fullRankingSnapshotV1(result,date);
 assert.equal(full.buyRecords.length,759);
 assert.equal(full.sellRecords.length,1031);
 assert.equal(full.buyRecords[0].symbol,'3293');
 assert.equal(full.sellRecords[0].symbol,'4771');
 assert.equal(full.buyRecords.at(-1).rankingPosition,759);
 assert.equal(full.sellRecords.at(-1).rankingPosition,1031);
 assert.equal(new Set([...full.buyRecords,...full.sellRecords]
   .map(row=>`${date}:${row.symbol}:${row.direction}`)).size,1790);
 const {sql,writeSnapshot,readSnapshot}=inMemoryD1();
 const written=await writeSnapshot(FULL_RANKING_SNAPSHOT_KEY,full,date);
 assert(written.writtenChunks>8,'large cohort must span multiple D1 batches');
 const stored=await readSnapshot(FULL_RANKING_SNAPSHOT_KEY);
 assert.equal(stored.dataDate,date);
 assert.equal(stored.chunkCount,written.writtenChunks);
 assert.equal(stored.data.buyRecords.length,759);
 assert.equal(stored.data.sellRecords.length,1031);
 assert.deepEqual(JSON.parse(JSON.stringify(stored.data.buyRecords[0])),full.buyRecords[0]);
 assert.deepEqual(JSON.parse(JSON.stringify(stored.data.sellRecords[0])),full.sellRecords[0]);
 assert(validFullRankingSnapshotV1(stored.data,date));
 const diagnostic=fullRankingDiagnostic(stored.data,stored.dataDate,stored.chunkCount);
 assert.deepEqual([diagnostic.buyCount,diagnostic.sellCount,diagnostic.buyUniqueKeys,
   diagnostic.sellUniqueKeys,diagnostic.duplicateCount,diagnostic.isTop30Truncated],
   [759,1031,759,1031,0,false]);
 assert.equal(diagnostic.buySample[0].symbol,'3293');
 assert.equal(diagnostic.sellSample[0].symbol,'4771');
 assert.deepEqual(Object.keys(diagnostic.buySample[0]),[
   'symbol','name','direction','rankingPosition','priceDataDate','institutionalDataDate',
   'participationRatio','institutionalSignalsCount','etfSignalsCount','reasonsCount']);
 const marker=sql.prepare('SELECT payload FROM data_snapshots WHERE key=?').get(FULL_RANKING_SNAPSHOT_KEY);
 assert.match(marker.payload,/^@chunks:/);
 sql.close();
});

test('date mismatch, stale row, duplicate key and missing value stop full snapshot',()=>{
 assert.throws(()=>fullRankingSnapshotV1(result,'2026-09-18'),/DATE_MISMATCH/);
 assert.throws(()=>fullRankingSnapshotV1({...result,abnormalBuy:[
   {...result.abnormalBuy[0],institutionalDataDate:'2026-09-18'}]},date),/ROW_INVALID/);
 assert.throws(()=>fullRankingSnapshotV1({...result,abnormalBuy:[
   result.abnormalBuy[0],result.abnormalBuy[0]]},date),/ROW_INVALID/);
 assert.throws(()=>fullRankingSnapshotV1({...result,abnormalSell:[
   {...result.abnormalSell[0],turnoverValue:null}]},date),/ROW_INVALID/);
 assert.equal(validFullRankingSnapshotV1({...fullRankingSnapshotV1(result,date),buyRecords:[]},'2026-09-25'),false);
});

test('the live reader writes full cohort first and retains Top 30 UI snapshot unchanged',async()=>{
 const snapshot=inMemoryD1();
 await snapshot.writeSnapshot('institutional-ranking:canonical-daily:v1',
   {tradeDate:date,dailyRows:[{id:'3293'}]},date);
 await snapshot.writeSnapshot('market-heatmap:test:test:freshness-v2',
   {dataDate:date,stocks:prices},date);
 let calculations=0;
 const ledger=loadLedger(snapshot);
 const reader=loadReader(snapshot,async()=>{calculations++;return {
   institutionalDataDate:date,priceDataDate:date,
   institutionalSource:result.institutionalSource,etfSource:result.etfSource,
   rows:[...buys,...sells],
 }},ledger);
 const ui=await reader.readAnomalyRankingForUi();
 assert.equal(calculations,1);
 assert.equal(ui.buyCount,759);
 assert.equal(ui.sellCount,1031);
 assert.equal(ui.abnormalBuy.length,30);
 assert.equal(ui.abnormalSell.length,30);
 const savedFull=await reader.readFullRankingSnapshotV1();
 assert(savedFull);
 assert.equal(savedFull.buyRecords.length,759);
 assert.equal(savedFull.sellRecords.length,1031);
 assert.equal(savedFull.buyRecords[0].symbol,'3293');
 assert.equal(savedFull.sellRecords[0].symbol,'4771');
 const savedLedger=await snapshot.readSnapshot(ledger.signalHistoryKey(date));
 assert.equal(savedLedger.data.events.length,1790);
 const savedUi=await snapshot.readSnapshot('anomaly-intelligence:phase10b-ranking-ui:v1');
 assert.deepEqual(JSON.parse(JSON.stringify(savedUi.data)),JSON.parse(JSON.stringify(ui)));
 await reader.readAnomalyRankingForUi();
 assert.equal(calculations,1,'unchanged-date UI reads must not recalculate');
 snapshot.sql.close();
});

test('Signal History stores each full-snapshot event once and preserves source values',async()=>{
 const snapshot=inMemoryD1(),full=fullRankingSnapshotV1(result,date);
 const ledger=loadLedger(snapshot);
 await snapshot.writeSnapshot(FULL_RANKING_SNAPSHOT_KEY,full,date);
 const first=await ledger.captureSignalHistoryV1A();
 const second=await ledger.captureSignalHistoryV1A();
 const saved=await snapshot.readSnapshot(ledger.signalHistoryKey(date));
 assert.equal(first.added,1790);
 assert.equal(second.added,0);
 assert.equal(saved.data.events.length,1790);
 assert.deepEqual(JSON.parse(JSON.stringify(second.ledger)),JSON.parse(JSON.stringify(first.ledger)));
 const summary=ledger.signalHistorySummary(saved.data,full,second.added);
 assert.deepEqual([summary.buyEvents,summary.sellEvents,summary.total,summary.uniqueKeys,
   summary.duplicates,summary.added],[759,1031,1790,1790,0,0]);
 assert(summary.buySample.every(row=>row.matchesFullSnapshot));
 assert(summary.sellSample.every(row=>row.matchesFullSnapshot));
 assert.equal(summary.buySample[0].symbol,'3293');
 assert.equal(summary.sellSample[0].symbol,'4771');
 assert.equal(summary.buySample[0].signalDate,date);
 assert.equal(summary.buySample[0].priceDataDate,date);
 assert.equal(summary.buySample[0].institutionalDataDate,date);
 assert.equal(summary.buySample[0].etfSignals.length,0);
 assert.notEqual(summary.buySample[0].capturedAt,date);
 assert.match(snapshot.sql.prepare('SELECT payload FROM data_snapshots WHERE key=?')
   .get(ledger.signalHistoryKey(date)).payload,/^@chunks:/);
 snapshot.sql.close();
});

test('Signal History rejects stale source date without writing a ledger',async()=>{
 const snapshot=inMemoryD1(),ledger=loadLedger(snapshot),full=fullRankingSnapshotV1(result,date);
 await snapshot.writeSnapshot(FULL_RANKING_SNAPSHOT_KEY,full,'2026-09-25');
 await assert.rejects(()=>ledger.captureSignalHistoryV1A(),/SOURCE_OR_DATE_INVALID/);
 assert.equal(await snapshot.readSnapshot(ledger.signalHistoryKey('2026-09-25')),null);
 snapshot.sql.close();
});

test('V1B D1 snapshot starts pending and repeated capture does not alter V1A or duplicate outcomes',async()=>{
 const snapshot=inMemoryD1(),ledger=loadLedger(snapshot),full=fullRankingSnapshotV1(result,date);
 await snapshot.writeSnapshot(FULL_RANKING_SNAPSHOT_KEY,full,date);
 const source=(await ledger.captureSignalHistoryV1A()).ledger,original=JSON.stringify(source);
 const outcomes=loadOutcomes(snapshot,ledger);
 const first=await outcomes.matureSignalOutcomesV1B();
 assert.equal(first.length,1);assert.equal(first[0].total,1790);assert.equal(first[0].unique,1790);
 assert.equal(first[0].outcome5D.pending,1790);assert.equal(first[0].outcome10D.pending,1790);
 assert.equal(first[0].outcome20D.pending,1790);
 const saved=(await snapshot.readSnapshot(outcomes.outcomeKey(date))).data;
 assert.equal(saved.events.length,1790);
 const second=await outcomes.matureSignalOutcomesV1B();assert.equal(second[0].changed,false);
 const nextDate='2026-09-25',canonicalPrices=prices.map(row=>({...row,tradeDate:nextDate,status:'valid',close:102}));
 await snapshot.writeSnapshot('market-heatmap:test:test:freshness-v2',
  {dataDate:nextDate,stocks:canonicalPrices},nextDate);
 assert.equal(await outcomes.captureOutcomePriceDay({dataDate:nextDate,stocks:canonicalPrices}),true);
 assert.equal(await outcomes.captureOutcomePriceDay({dataDate:nextDate,stocks:canonicalPrices}),false);
 assert.equal((await outcomes.matureSignalOutcomesV1B())[0].outcome5D.pending,1790);
 await assert.rejects(()=>outcomes.captureOutcomePriceDay({dataDate:date,stocks:canonicalPrices}),/DATE_GUARD/);
 assert.equal(JSON.stringify((await snapshot.readSnapshot(ledger.signalHistoryKey(date))).data),original);
 assert.equal((await outcomes.readOutcomeSummaryV1B(date)).duplicates,0);
 snapshot.sql.close();
});
