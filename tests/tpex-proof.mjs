import {DatabaseSync} from 'node:sqlite';import {build} from 'esbuild';import {readFileSync,writeFileSync} from 'node:fs';import assert from 'node:assert/strict';
const sql=new DatabaseSync('/tmp/tpex-proof.sqlite');
sql.exec('CREATE TABLE IF NOT EXISTS data_snapshots(key TEXT PRIMARY KEY,payload TEXT,data_date TEXT,updated_at INTEGER); CREATE TABLE IF NOT EXISTS data_snapshot_chunks(key TEXT,chunk_index INTEGER,payload TEXT,PRIMARY KEY(key,chunk_index));');
const db={prepare(query){return {bind(...args){return {async run(){sql.prepare(query).run(...args);return {success:true}},async first(){return sql.prepare(query).get(...args)||null},async all(){return {results:sql.prepare(query).all(...args)}}}}}},async batch(stmts){sql.exec('BEGIN');try{const r=[];for(const s of stmts)r.push(await s.run());sql.exec('COMMIT');return r}catch(e){sql.exec('ROLLBACK');throw e}}};
globalThis.__proofDB=db;
const b=await build({entryPoints:['lib/institutional-tpex-history.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'env',setup(b){b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'proof'}));b.onLoad({filter:/.*/,namespace:'proof'},()=>({contents:'export const env={DB:globalThis.__proofDB};'}));}}]});
const m=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
const raw=JSON.parse(readFileSync('reports/tpex-proof-20260917.json','utf8'));const date='2026-09-17';
const stored=await m.storeTpexDay(date,raw);const read=await m.readTpexDay(date);assert.deepEqual(read,stored);
for(const r of read.rows)assert.equal(r.total,r.foreign+r.trust+r.dealer);
const proof={date,httpStatus:200,officialRows:raw.tables[0].data.length,ordinaryRows:read.rows.length,quarantine:read.quarantine.length,parse:'PASS',normalize:'PASS',sqliteWriteRead:'PASS',productionD1:'UNVERIFIED'};
writeFileSync('reports/tpex-history-proof.json',JSON.stringify(proof,null,2));console.log(proof);

await assert.rejects(m.finalizeTpexHistory(),/CALENDAR_INCOMPLETE/);
const empty={date:'20260913',stat:'ok',tables:[{fields:['代號'],data:[],totalCount:0},{}]};
assert.equal(m.isTpexNoData('2026-09-13',empty),true);
assert.equal(m.isTpexNoData('2026-09-14',empty),false);
assert.equal(m.isTpexNoData('2026-09-13',{...empty,stat:'error'}),false);
assert.equal(m.isTpexNoData('2026-09-13',{...empty,tables:[{}]}),false);
console.log('empty-table classification and incomplete-calendar guard PASS');

if(process.env.TWSE_PROOF_FILE){
 const rawTw=JSON.parse(readFileSync(process.env.TWSE_PROOF_FILE,'utf8'));
 const built=await build({entryPoints:['lib/institutional-market-history.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'env',setup(b){b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'proof'}));b.onLoad({filter:/.*/,namespace:'proof'},()=>({contents:'export const env={DB:globalThis.__proofDB};'}));}}]});
 const market=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
 const stored=await market.storeTwseDay('2026-09-17',rawTw);
 for(const row of stored.rows)assert.equal(row.total,row.foreign+row.trust+row.dealer);
 assert.ok(stored.recordCount>1000);assert.equal(stored.quarantine.length,0);
 console.log('TWSE official parse, totals, SQLite write/read PASS',stored.recordCount);
}
