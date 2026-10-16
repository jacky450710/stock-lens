import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {runtime,loadRuntime} from './v2-runtime.mjs';
import {restoreExport} from '../scripts/market-export-restore.mjs';
import {canonical,digest,verifyChunk,verifyManifest} from '../lib/market-export-format.ts';

// Local fixture DB only. No HTTP, credentials or hosted D1 are used by tests.
const sqlite=runtime();
const {marketReadonlyExport:handle,MARKET_TABLES}=await loadRuntime('lib/market-readonly-export.ts');
const secret='test-only-do-not-deploy',id='site-scoped-owner-test-id';
const config={siteId:'appgprj_6ac7d3e5dd448191a733e606cae4b7b2',enabled:'1',adminIds:id,secret,db:globalThis.__v2env.DB};
const root='https://source.invalid/internal/market-data-export';
const key='official-price-day:TWSE:2026-10-14';
const large=JSON.stringify({fixture:true,rows:[{symbol:'2330',close:100}],description:'驗證完整大型 JSON 🏁 café\n'.repeat(11000)});
sqlite.prepare('INSERT INTO data_snapshots(key,payload,data_date,updated_at) VALUES(?,?,?,?)').run(key,large,'2026-10-14',1);
const pk='official-price-day:TPEx:2026-10-14',generation=pk+':1:fixture',parts=['{"fixture":true,"中文":"🏁測試","rows":','[{"symbol":"6488","close":100}]}'];
sqlite.prepare('INSERT INTO data_snapshots VALUES(?,?,?,?)').run(pk,'@chunks:'+generation+':2','2026-10-14',1);
for(let i=0;i<parts.length;i++)sqlite.prepare('INSERT INTO data_snapshot_chunks VALUES(?,?,?)').run(generation,i,parts[i]);
// Canaries live ONLY in forbidden local tables. The exporter must not query them.
sqlite.prepare('INSERT INTO members VALUES(?,?,?,?,?,?,?)').run('member-private','private@example.invalid',5,0,0,1,0);
sqlite.exec('CREATE TABLE market_snapshot_jobs(id TEXT PRIMARY KEY,lease_until INTEGER NOT NULL,payload TEXT NOT NULL)');
sqlite.prepare('INSERT INTO market_snapshot_jobs VALUES(?,?,?)').run('premium-update-v24:etf',0,JSON.stringify({leaseToken:'private-job-token',secret:'must-not-export'}));

const request=(params,headers={},method='GET')=>new Request(root+'?'+new URLSearchParams(params),{method,headers:{'oai-authenticated-user-id':id,...headers}});
async function packet(params,vars=config,headers={},method='GET') {const response=await handle(request(params,headers,method),vars);return {status:response.status,body:await response.json(),headers:response.headers};}
async function collect(params) {
  const start=(await packet({action:'start',...params})).body;
  assert.equal(start.kind,'start',JSON.stringify(start));
  const packets=[];let cursor=start.nextCursor,end;
  for(let i=0;i<1000;i++) {
    const r=await packet({action:'next',cursor});
    assert.equal(r.status,200,JSON.stringify(r.body));
    if(r.body.kind==='complete'){end=r.body;break;}
    packets.push(r.body);cursor=r.body.nextCursor;
  }
  assert.ok(end);return {start,packets,end};
}
function quiet() {const old={info:console.info,warn:console.warn},logs=[];console.info=(...args)=>logs.push(args);console.warn=(...args)=>logs.push(args);return {logs,restore(){Object.assign(console,old);}};}
const logging=quiet();
test.after(()=>logging.restore());

test('default disabled and wrong Site reject before any D1 read',async()=>{
  const db={prepare(){throw Error('MUST_NOT_READ_DB');}};
  for(const vars of [{...config,enabled:undefined,db},{...config,siteId:'another-site',db},{...config,upstream:'https://source.invalid',db}])assert.equal((await packet({action:'start',dataset:'etf-master'},vars)).status,403);
});
test('stable platform administrator ID required; email/session/header guesses grant nothing',async()=>{
  for(const [headers,vars] of [[{'oai-authenticated-user-id':'','oai-authenticated-user-email':'owner@example.invalid',cookie:'session=anything'},config],[{'oai-authenticated-user-id':'ordinary-member'},config],[{}, {...config,adminIds:''}],[{}, {...config,secret:''}]])assert.equal((await packet({action:'start',dataset:'etf-master'},vars,headers)).status,403);
});
test('cross-origin and write methods are rejected',async()=>{
  assert.equal((await packet({action:'start',dataset:'etf-master'},config,{origin:'https://evil.invalid'})).status,403);
  assert.equal((await packet({action:'start',dataset:'etf-master'},config,{'sec-fetch-site':'cross-site'})).status,403);
  assert.equal((await packet({action:'start',dataset:'etf-master'},config,{},'POST')).status,405);
});
test('allowlist rejects members, auth, raw checkpoints, unknown keys and SQL injection',async()=>{
  assert.deepEqual(Object.keys(MARKET_TABLES).sort(),['data_snapshot_chunks','data_snapshots','etf_master','production_etf_universe']);
  for(const params of [{dataset:'members'},{dataset:'email_sessions'},{dataset:'market_snapshot_jobs'},{dataset:'official-quotes',key:'stock:2330'},{dataset:'official-quotes',key:key+"' OR 1=1 --"},{dataset:'etf-holdings',key:'etf:holdings:unknown'},{dataset:'market-derived',key:'premium-input:private'}])assert.equal((await packet({action:'start',...params})).status,400);
});
test('unknown/duplicate parameters and arbitrary OFFSET are rejected',async()=>{
  assert.equal((await packet({action:'start',dataset:'etf-master',offset:'1'})).status,400);
  const response=await handle(new Request(root+'?action=start&dataset=etf-master&dataset=members',{headers:{'oai-authenticated-user-id':id}}),config);
  assert.equal(response.status,400);
});

let big,bigResult;
test('large Unicode JSON is segmented by bytes without truncation, and SQLite readback is exact',async()=>{
  big=await collect({dataset:'official-quotes',key});
  assert.ok(big.packets.length>25);
  assert.equal(big.end.manifest.recordCount,1);
  for(const [i,p] of big.packets.entries()) {await verifyChunk(p,big.start.header.exportId,i);assert.ok(p.chunk.payload.byteLength<=8192);assert.ok(Buffer.byteLength(canonical(p.chunk))<30000);}
  const dest=new DatabaseSync(':memory:');
  bigResult=await restoreExport(big.start,big.packets,big.end,dest);
  assert.equal(dest.prepare('SELECT payload FROM data_snapshots WHERE key=?').get(key).payload,large);
  assert.equal(Buffer.byteLength(dest.prepare('SELECT payload FROM data_snapshots').get().payload),Buffer.byteLength(large));
  assert.equal(bigResult.rows,1);assert.equal(bigResult.productionBackupVerified,false);
  assert.equal(bigResult.manifest.chunkSha256.length,big.packets.length);await verifyManifest(bigResult.manifest);
  dest.close();
});
test('published chunk generation exports pointer + every full storage row and restores reconstructible JSON',async()=>{
  const value=await collect({dataset:'official-quotes',key:pk});
  assert.equal(value.end.manifest.recordCount,3);
  const db=new DatabaseSync(':memory:');await restoreExport(value.start,value.packets,value.end,db);
  const chunks=db.prepare('SELECT payload FROM data_snapshot_chunks WHERE key=? ORDER BY chunk_index').all(generation).map(r=>r.payload).join('');
  assert.equal(chunks,parts.join(''));assert.equal(JSON.parse(chunks).rows[0].symbol,'6488');db.close();
});
test('ETF single-table keyset pages preserve every column and original schema constraints',async()=>{
  const calls=[],wrapped={prepare(sql){calls.push(sql);return config.db.prepare(sql);}};
  const start=(await packet({action:'start',dataset:'etf-master'},{...config,db:wrapped})).body;
  let cursor=start.nextCursor,seen=[],end;
  for(let i=0;i<1000;i++) {const r=(await packet({action:'next',cursor},{...config,db:wrapped})).body;if(r.kind==='complete'){end=r;break;}seen.push(r);cursor=r.nextCursor;}
  assert.equal(end.manifest.recordCount,sqlite.prepare("SELECT COUNT(*) n FROM etf_master WHERE status='listed'").get().n);
  assert.equal(new Set(seen.map(p=>p.chunk.fields.etf_code)).size,end.manifest.recordCount);
  assert.ok(calls.some(s=>s.includes('"etf_code">?')));assert.ok(calls.every(s=>!(/\bOFFSET\b|\b(?:INSERT|UPDATE|DELETE|REPLACE)\b/i.test(s))));
  assert.ok(calls.every(s=>!s.includes('members')&&!s.includes('market_snapshot_jobs')));
  const db=new DatabaseSync(':memory:');await restoreExport(start,seen,end,db);
  assert.equal(db.prepare('SELECT sql FROM sqlite_master WHERE name=\'etf_master\'').get().sql,sqlite.prepare('SELECT sql FROM sqlite_master WHERE name=\'etf_master\'').get().sql);
  db.close();
});
test('mutating published pointer invalidates the cursor; no mixed version completion',async()=>{
  const s=(await packet({action:'start',dataset:'official-quotes',key:pk})).body;
  sqlite.prepare('UPDATE data_snapshots SET updated_at=2 WHERE key=?').run(pk);
  const r=await packet({action:'next',cursor:s.nextCursor});assert.equal(r.status,409);assert.equal(r.body.error,'EXPORT_PUBLISHED_VERSION_CHANGED');
  sqlite.prepare('UPDATE data_snapshots SET updated_at=1 WHERE key=?').run(pk);
});
test('mutable tables and generation exports explicitly remain consistency unverified',()=>{
  assert.equal(big.end.manifest.consistency,'unverified');assert.equal(big.end.manifest.writerSafetyGateSatisfied,false);
  assert.match(big.end.manifest.consistencyReason,/immutability is not guaranteed/);
});
test('cursor tampering and expiry fail closed without using caller-supplied SQL',async()=>{
  const s=(await packet({action:'start',dataset:'etf-master'})).body;
  const p=s.nextCursor;assert.equal((await packet({action:'next',cursor:(p[0]==='A'?'B':'A')+p.slice(1)})).status,409);
  const old=Date.now;try{Date.now=()=>old()+3600001;assert.equal((await packet({action:'next',cursor:p})).body.error,'EXPORT_CURSOR_EXPIRED');}finally{Date.now=old;}
});
test('same cursor is safe to retry and produces identical chunk/checksum with no writes',async()=>{
  const s=(await packet({action:'start',dataset:'official-quotes',key})).body;
  const a=(await packet({action:'next',cursor:s.nextCursor})).body,b=(await packet({action:'next',cursor:s.nextCursor})).body;
  assert.deepEqual(a,b);
});
test('live schema drift fails instead of silently dropping new columns',async()=>{
  sqlite.exec('ALTER TABLE etf_master ADD COLUMN unpublished_field TEXT');
  try{assert.equal((await packet({action:'start',dataset:'etf-master'})).body.error,'EXPORT_SCHEMA_CHANGED');}finally{sqlite.exec('ALTER TABLE etf_master DROP COLUMN unpublished_field');}
});
test('incomplete or noncontiguous generations are rejected',async()=>{
  sqlite.prepare('UPDATE data_snapshot_chunks SET chunk_index=4 WHERE key=? AND chunk_index=1').run(generation);
  try{assert.equal((await packet({action:'start',dataset:'official-quotes',key:pk})).body.error,'EXPORT_GENERATION_INVALID');}finally{sqlite.prepare('UPDATE data_snapshot_chunks SET chunk_index=1 WHERE key=? AND chunk_index=4').run(generation);}
});
test('missing published record is not exported as empty success',async()=>{
  assert.equal((await packet({action:'start',dataset:'official-quotes',key:'official-price-day:TWSE:2026-10-15'})).body.error,'EXPORT_PUBLISHED_SNAPSHOT_MISSING');
});
test('manifest, chunk, length, ordering and incomplete-file corruption are detected',async()=>{
  await assert.rejects(verifyManifest({...big.end.manifest,recordCount:2}),/HASH_MISMATCH/);
  await assert.rejects(verifyChunk({...big.packets[0],byteLength:1},big.start.header.exportId,0),/HASH_MISMATCH/);
  await assert.rejects(verifyChunk({...big.packets[0],chunk:{...big.packets[0].chunk,fields:{key:'wrong'}}},big.start.header.exportId,0),/HASH_MISMATCH/);
  for(const list of [big.packets.slice(1),big.packets.slice(0,-1),[...big.packets,big.packets[0]]]){const db=new DatabaseSync(':memory:');await assert.rejects(restoreExport(big.start,list,big.end,db));assert.equal(db.prepare('SELECT COUNT(*) n FROM data_snapshots').get().n,0);db.close();}
});
test('duplicates reject by default; verify-identical is explicit and never overwrites different content',async()=>{
  const db=new DatabaseSync(':memory:');await restoreExport(big.start,big.packets,big.end,db);
  await assert.rejects(restoreExport(big.start,big.packets,big.end,db),/DUPLICATE_ROW/);
  assert.equal((await restoreExport(big.start,big.packets,big.end,db,{duplicate:'verify-identical'})).rows,1);
  db.prepare('UPDATE data_snapshots SET payload=? WHERE key=?').run('changed-local-content',key);
  await assert.rejects(restoreExport(big.start,big.packets,big.end,db,{duplicate:'verify-identical'}),/DUPLICATE_ROW/);db.close();
});
test('ordinary market export cannot query sensitive tables, and logs contain no content/cursors',()=>{
  const log=JSON.stringify(logging.logs);assert.doesNotMatch(log,/private@example|private-job-token|must-not-export|test-only-do-not-deploy|驗證完整大型|nextCursor|payload|oai-authenticated-user-id/);
  assert.ok(log.includes('market_export_batch'));assert.ok(log.includes('market_export_error'));
  const source=readFileSync('lib/market-readonly-export.ts','utf8');assert.doesNotMatch(source,/\.run\(|\.batch\(|readSnapshot|writeSnapshot|runUpdateStep|fetch\(/);
  const route=readFileSync('app/internal/market-data-export/route.ts','utf8');assert.doesNotMatch(route,/membership|writer-diagnostics|data-update/);
});
test('responses are private no-store, with no permissive CORS',async()=>{
  const r=await packet({action:'start',dataset:'etf-master'});assert.match(r.headers.get('cache-control'),/no-store/);assert.equal(r.headers.get('access-control-allow-origin'),null);
});
test('oversize scalar fails without truncating or returning that content',async()=>{
  const old=sqlite.prepare('SELECT source FROM etf_master ORDER BY etf_code LIMIT 1').get();
  const code=sqlite.prepare('SELECT etf_code FROM etf_master ORDER BY etf_code LIMIT 1').get().etf_code;
  sqlite.prepare('UPDATE etf_master SET source=? WHERE etf_code=?').run('X'.repeat(9000),code);
  try {
    const start=(await packet({action:'start',dataset:'etf-master'})).body;
    const r=await packet({action:'next',cursor:start.nextCursor});assert.equal(r.body.error,'EXPORT_SCALAR_LIMIT');assert.ok(JSON.stringify(r.body).length<100);
  }finally{sqlite.prepare('UPDATE etf_master SET source=? WHERE etf_code=?').run(old.source,code);}
});
test('one in-flight operation per isolate rejects concurrent owner requests without extra queries',async()=>{
  let release;const wait=new Promise(resolve=>{release=resolve});let calls=0;
  const blocking={prepare(sql){const statement=config.db.prepare(sql);return {bind(...args){statement.bind(...args);return this;},async first(){calls++;await wait;return statement.first();},all(){return statement.all();}};}};
  const first=packet({action:'start',dataset:'etf-master'},{...config,db:blocking});
  await new Promise(resolve=>setImmediate(resolve));
  const busy=await packet({action:'start',dataset:'etf-master'});assert.equal(busy.status,429);assert.equal(busy.body.error,'EXPORT_BUSY');
  assert.equal(calls,1);release();assert.equal((await first).status,200);
});
test('completion detects concurrent insert/count change instead of silently dropping rows',async()=>{
  const s=(await packet({action:'start',dataset:'etf-master'})).body;
  const rows=sqlite.prepare("SELECT etf_code FROM etf_master WHERE status='listed'").all();
  sqlite.prepare("UPDATE etf_master SET status='test-unlisted' WHERE etf_code=?").run(rows[0].etf_code);
  try {
    let cursor=s.nextCursor,last;
    for(let i=0;i<400;i++){const r=await packet({action:'next',cursor});last=r;if(r.status!==200||r.body.kind==='complete')break;cursor=r.body.nextCursor;}
    assert.equal(last.status,409);assert.equal(last.body.error,'EXPORT_SOURCE_CHANGED');
  }finally{sqlite.prepare("UPDATE etf_master SET status='listed' WHERE etf_code=?").run(rows[0].etf_code);}
});
