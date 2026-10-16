import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,statSync,chmodSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build} from 'esbuild';
import {canonical,digest,sha256,sealManifest,verifyManifest} from '../lib/market-export-format.ts';
import {restoreExport} from '../scripts/market-export-restore.mjs';
import {privateBackupStore,encryptBackupObject,decryptBackupObject} from '../scripts/private-market-backup-store.mjs';

// All values are explicitly synthetic, non-sensitive fixtures. No real Site,
// D1, member table, official API, credential or owner key is accessed.
const root=mkdtempSync(join(tmpdir(),'stock-lens-backup-fixture-'));chmodSync(root,0o700);
const key=randomBytes(32),fixtureId=crypto.randomUUID();
const bundle=await build({entryPoints:['lib/market-readonly-export.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {marketReadonlyExport}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const snapshotKey='official-price-day:TWSE:2026-10-14',date='2026-10-14';
const columnsSQL='CREATE TABLE data_snapshots(key TEXT PRIMARY KEY NOT NULL,payload TEXT NOT NULL,data_date TEXT,updated_at INTEGER NOT NULL); CREATE TABLE data_snapshot_chunks(key TEXT NOT NULL,chunk_index INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(key,chunk_index));';
const adapter=db=>({prepare(sql){let args=[];return {bind(...next){args=next;return this;},async first(){return db.prepare(sql).get(...args)||null;},async all(){return {results:db.prepare(sql).all(...args)};}};}});
const config=db=>({siteId:'appgprj_6ac7d3e5dd448191a733e606cae4b7b2',enabled:'1',adminIds:'fixture-platform-owner',secret:'synthetic-fixture-signing-value-not-production',db:adapter(db)});
const request=params=>new Request('https://fixture.invalid/internal/market-data-export?'+new URLSearchParams(params),{headers:{'oai-authenticated-user-id':'fixture-platform-owner'}});
async function call(db,params){const r=await marketReadonlyExport(request(params),config(db));const value=await r.json();assert.equal(r.status,200,JSON.stringify(value));return value;}
const quiet=console.info;console.info=()=>{};
test.after(()=>{console.info=quiet;key.fill(0);rmSync(root,{recursive:true,force:true});});

test('export -> encrypted private filesystem -> isolated SQLite -> checksum, on a real read-only local transaction',async()=>{
  const sourcePath=join(root,'source-fixture.sqlite'),source=new DatabaseSync(sourcePath);
  source.exec(columnsSQL);
  const payload=canonical({testFixture:true,notCurrentMarketData:true,tradeDate:date,source:'synthetic non-sensitive validation fixture',rows:[{symbol:'2330',open:100,high:102,low:98,close:101,volume:1000}],description:'非正式行情・完整 UTF-8 還原 🏁 '.repeat(18000)});
  // Fixture application validation is real, but cannot prove official provenance.
  const parsed=JSON.parse(payload);
  assert.ok(parsed.rows.every(r=>r.high>=Math.max(r.open,r.close,r.low)&&r.low<=Math.min(r.open,r.close,r.high)&&r.volume>=0));
  const pieces=[];for(let i=0;i<payload.length;i+=12000)pieces.push(payload.slice(i,i+12000));
  const generation=snapshotKey+':fixture:'+fixtureId;
  source.prepare('INSERT INTO data_snapshots VALUES(?,?,?,?)').run(snapshotKey,'@chunks:'+generation+':'+pieces.length,date,1);
  for(const [i,piece] of pieces.entries())source.prepare('INSERT INTO data_snapshot_chunks VALUES(?,?,?)').run(generation,i,piece);
  source.close();chmodSync(sourcePath,0o400);
  const before=await sha256(readFileSync(sourcePath).toString('base64'));
  const reader=new DatabaseSync(sourcePath,{readOnly:true});
  reader.exec('BEGIN');reader.prepare('SELECT key FROM data_snapshots LIMIT 1').get();
  assert.throws(()=>reader.prepare('DELETE FROM data_snapshots').run(),/readonly/i);
  const start=await call(reader,{action:'start',dataset:'official-quotes',key:snapshotKey});
  const store=privateBackupStore(join(root,'encrypted'),key,start.header.exportId),receipts=[];
  // Never persist live authorization cursors or other tokens in a backup.
  receipts.push(await store.put('start.json',{kind:'start',header:start.header}));
  let cursor=start.nextCursor,index=0,complete;
  for(;index<1000;) {
    const packet=await call(reader,{action:'next',cursor});
    if(packet.kind==='complete'){complete=packet;break;}
    const {nextCursor,...withoutCursor}=packet;
    receipts.push(await store.put(String(index++).padStart(6,'0')+'.json',withoutCursor));cursor=nextCursor;
  }
  assert.ok(complete);assert.equal(complete.manifest.recordCount,pieces.length+1);
  receipts.push(await store.put('complete.json',{kind:'complete',manifest:complete.manifest}));
  reader.exec('ROLLBACK');reader.close();
  assert.equal(await sha256(readFileSync(sourcePath).toString('base64')),before);
  const storageManifest=await sealManifest({format:'stock-lens-private-storage-receipt-v1',fixtureOnly:true,exportId:start.header.exportId,sourceSiteId:start.header.sourceSiteId,snapshotVersion:start.header.snapshotVersion,exportManifestSha256:complete.manifest.manifestSha256,exportConsistency:'unverified',localReadTransactionVerified:true,productionSnapshotConsistencyVerified:false,writerSafetyGateSatisfied:false,objects:receipts});
  const storageReceipt=await store.put('manifest.json',storageManifest);
  const readManifest=await store.get('manifest.json',storageReceipt);
  const {manifestSha256,...manifestFields}=readManifest;assert.equal(await digest(manifestFields),manifestSha256);
  const get=async name=>store.get(name,readManifest.objects.find(r=>r.name===name));
  const savedStart=await get('start.json'),savedEnd=await get('complete.json');
  assert.equal(savedEnd.manifest.manifestSha256,storageManifest.exportManifestSha256);
  await verifyManifest(savedEnd.manifest);
  const dbPath=join(root,'isolated-restore.sqlite');
  const fd=await import('node:fs');const handle=fd.openSync(dbPath,'wx',0o600);fd.closeSync(handle);
  const restored=new DatabaseSync(dbPath);
  const packets=[];for(let i=0;i<index;i++)packets.push(await get(String(i).padStart(6,'0')+'.json'));
  const result=await restoreExport(savedStart,packets,savedEnd,restored);
  await verifyManifest(result.manifest);
  assert.equal(result.manifest.serverManifestSha256,storageManifest.exportManifestSha256);
  const actual=restored.prepare('SELECT payload FROM data_snapshot_chunks WHERE key=? ORDER BY chunk_index').all(generation).map(r=>r.payload).join('');
  assert.equal(actual,payload);assert.equal(await sha256(actual),await sha256(payload));
  assert.equal(restored.prepare('SELECT COUNT(*) n FROM data_snapshot_chunks').get().n,pieces.length);
  assert.equal(restored.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  restored.close();
  assert.equal(statSync(dbPath).mode&0o777,0o600);assert.equal(statSync(join(root,'encrypted')).mode&0o777,0o700);
  for(const receipt of [...receipts,storageReceipt]) {
    const path=join(root,'encrypted',receipt.name+'.encrypted');assert.equal(statSync(path).mode&0o777,0o600);
    const bytes=readFileSync(path,'utf8');assert.ok(!bytes.includes('非正式行情'));assert.ok(!bytes.includes('nextCursor'));assert.ok(!bytes.includes('synthetic-fixture-signing-value'));
  }
  const report={fixtureOnly:true,productionExport:'not run',officialDataBackupVerified:false,localReadOnlyTransaction:true,readOnlyWriteRejected:true,sourceFileUnchanged:true,sourceRows:pieces.length+1,restoredRows:result.rows,exportChunks:index,payloadBytes:Buffer.byteLength(payload),payloadSha256:await sha256(payload),exportManifestSha256:complete.manifest.manifestSha256,expandedManifestSha256:result.manifest.manifestSha256,encryptedStorageManifestSha256:manifestSha256,encryption:'AES-256-GCM',privatePermissionsVerified:true,fullPayloadReadback:true,versionConsistency:'unverified for production',writerSafetyGateSatisfied:false};
  // Only a sanitized receipt may leave the private temporary fixture directory.
  if(process.env.MARKET_BACKUP_TEST_REPORT)writeFileSync(process.env.MARKET_BACKUP_TEST_REPORT,JSON.stringify(report,null,2)+'\n',{mode:0o600});
});

test('authenticated encryption rejects wrong key, damaged ciphertext and renamed objects',async()=>{
  const envelope=await encryptBackupObject({fixtureOnly:true,message:'private fixture'},key,{name:'start.json',exportId:fixtureId});
  assert.deepEqual(await decryptBackupObject(envelope,key,{name:'start.json',exportId:fixtureId}),{fixtureOnly:true,message:'private fixture'});
  await assert.rejects(decryptBackupObject(envelope,randomBytes(32),{name:'start.json',exportId:fixtureId}),/AUTHENTICATION_FAILED/);
  const bytes=Buffer.from(envelope.ciphertext,'base64');bytes[0]^=1;
  await assert.rejects(decryptBackupObject({...envelope,ciphertext:bytes.toString('base64')},key,{name:'start.json',exportId:fixtureId}),/AUTHENTICATION_FAILED/);
  await assert.rejects(decryptBackupObject(envelope,key,{name:'complete.json',exportId:fixtureId}),/ENVELOPE_INVALID/);
});
test('private storage refuses permissive directories, symlinks, duplicates and changed file checksums',async()=>{
  const directory=join(root,'permissive');mkdirSync(directory,{mode:0o755});chmodSync(directory,0o755);
  assert.throws(()=>privateBackupStore(directory,key,fixtureId),/NOT_PRIVATE/);
  const store=privateBackupStore(join(root,'negative-store'),key,fixtureId),receipt=await store.put('start.json',{fixtureOnly:true});
  await assert.rejects(store.put('start.json',{fixtureOnly:true}),/EEXIST/);
  const path=join(root,'negative-store','start.json.encrypted'),value=readFileSync(path,'utf8');writeFileSync(path,value+' ');
  await assert.rejects(store.get('start.json',receipt),/CIPHERTEXT_CHECKSUM_FAILED/);
  const {symlinkSync}=await import('node:fs');symlinkSync(path,join(root,'negative-store','complete.json.encrypted'));
  await assert.rejects(store.get('complete.json'),/ELOOP/);
  assert.ok(!existsSync(join(root,'negative-store','key')));
});
test('counterexample: identical pointer and row length cannot prove version immutability',async()=>{
  const db=new DatabaseSync(':memory:');db.exec(columnsSQL);
  const a=canonical({fixtureOnly:true,note:'A'.repeat(25000)}),b=a.replaceAll('A','B');assert.equal(Buffer.byteLength(a),Buffer.byteLength(b));
  db.prepare('INSERT INTO data_snapshots VALUES(?,?,?,?)').run(snapshotKey,a,date,1);
  const start=await call(db,{action:'start',dataset:'official-quotes',key:snapshotKey});
  const first=await call(db,{action:'next',cursor:start.nextCursor}),packets=[first];
  db.prepare('UPDATE data_snapshots SET payload=? WHERE key=?').run(b,snapshotKey);
  let cursor=first.nextCursor,end;
  for(let i=0;i<10;i++){const p=await call(db,{action:'next',cursor});if(p.kind==='complete'){end=p;break;}packets.push(p);cursor=p.nextCursor;}
  assert.equal(end.manifest.consistency,'unverified');
  const dest=new DatabaseSync(':memory:');await restoreExport(start,packets,end,dest);
  const mixed=dest.prepare('SELECT payload FROM data_snapshots').get().payload;
  assert.notEqual(mixed,a);assert.notEqual(mixed,b);assert.ok(JSON.parse(mixed).note.includes('A')&&JSON.parse(mixed).note.includes('B'));
  // This is evidence to KEEP production blocked, not an integrity guarantee.
  db.close();dest.close();
});
test('a local header-only handler call is not evidence of platform administrator verification',async()=>{
  const db=new DatabaseSync(':memory:');db.exec(columnsSQL);db.prepare('INSERT INTO data_snapshots VALUES(?,?,?,?)').run(snapshotKey,'{"fixtureOnly":true}',date,1);
  const direct=await marketReadonlyExport(request({action:'start',dataset:'official-quotes',key:snapshotKey}),config(db));
  assert.equal(direct.status,200); // relies entirely on the external Sites dispatch trust boundary
  assert.equal((await direct.json()).header.consistency,'unverified');
  db.close();
});
