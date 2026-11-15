// Offline verification/restore only. Never contacts a Site or any production DB.
// Node >=22.18. Input files and resulting DB must stay in private local storage.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync,writeFileSync,existsSync,chmodSync,statSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {canonical,digest,hashChain,sealManifest,verifyManifest,verifyChunk,EXPORT_LIMITS} from '../lib/market-export-format.ts';

const allowedTables=new Set(['data_snapshots','data_snapshot_chunks','etf_master','production_etf_universe']);
const quote=s=>'"'+s+'"';

export async function restoreExport(start,packets,end,db,{duplicate='reject'}={}) {
  if(start?.kind!=='start'||end?.kind!=='complete'||!['reject','verify-identical'].includes(duplicate))throw Error('RESTORE_ENVELOPE_INVALID');
  const fields=await verifyManifest(end.manifest),h=start.header;
  for(const [k,v] of Object.entries(h))if(canonical(fields[k])!==canonical(v))throw Error('RESTORE_HEADER_MISMATCH');
  if(await digest(h.schema)!==h.schemaHash||h.schema.length>2)throw Error('RESTORE_SCHEMA_HASH_MISMATCH');
  const specs=new Map();
  for(const spec of h.schema) {
    if(!allowedTables.has(spec.table)||specs.has(spec.table)||!Array.isArray(spec.columns)||!Array.isArray(spec.primaryKey))throw Error('RESTORE_TABLE_NOT_ALLOWED');
    const names=spec.columns.map(([name,type])=>{if(!/^[a-z_]+$/.test(name)||!['TEXT','INTEGER','REAL'].includes(type))throw Error('RESTORE_COLUMN_INVALID');return name;});
    if(new Set(names).size!==names.length||!spec.primaryKey.length||spec.primaryKey.some(k=>!names.includes(k)))throw Error('RESTORE_SCHEMA_INVALID');
    // Prepare ONE CREATE TABLE statement (never executes a multi-statement
    // script); reject dependencies on any other table. Destination is local.
    const ddl=spec.ddl;
    const create=/^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`\[]?([a-z_]+)["`\]]?\s*\(/i.exec(ddl||'');
    if(!create||create[1]!==spec.table||/\b(?:REFERENCES|FOREIGN)\b/i.test(ddl)||Buffer.byteLength(ddl)>4096)throw Error('RESTORE_DDL_MISMATCH');
    const existing=db.prepare('SELECT name FROM sqlite_master WHERE type=\'table\' AND name=?').get(spec.table);
    if(!existing)db.prepare(ddl).run();
    const actual=db.prepare('PRAGMA table_info('+quote(spec.table)+')').all();
    if(canonical(actual.map(r=>[r.name,r.type]))!==canonical(spec.columns)||canonical(actual.filter(r=>r.pk).sort((a,b)=>a.pk-b.pk).map(r=>r.name))!==canonical(spec.primaryKey))throw Error('RESTORE_SCHEMA_MISMATCH');
    specs.set(spec.table,spec);
  }
  let chain='',count=0,index=0,active=null,hashes=[];
  const keys=new Set();
  db.exec('BEGIN');
  try {
    for(const packet of packets) {
      if(index>=EXPORT_LIMITS.chunks)throw Error('RESTORE_CHUNK_LIMIT');
      const chunk=await verifyChunk(packet,h.exportId,index++),spec=specs.get(chunk.table);
      if(!spec)throw Error('RESTORE_TABLE_NOT_ALLOWED');
      hashes.push(packet.sha256);chain=await hashChain(chain,packet.sha256);
      const payloadColumn=spec.columns.some(([c])=>c==='payload')?'payload':null;
      const scalarColumns=spec.columns.map(([c])=>c).filter(c=>c!==payloadColumn);
      if(canonical(Object.keys(chunk.fields).sort())!==canonical(scalarColumns.sort())||canonical(spec.primaryKey.map(k=>chunk.fields[k]))!==canonical(chunk.key)||Boolean(chunk.payload)!==Boolean(payloadColumn)||chunk.payload&&chunk.payload.column!==payloadColumn)throw Error('RESTORE_ROW_SHAPE_INVALID');
      const identity=canonical([chunk.table,chunk.key]),rowHash=await digest(chunk.fields);
      if(!active) {
        if(keys.has(identity)||chunk.payload?.offsetBytes>0)throw Error('RESTORE_ROW_ORDER_INVALID');
        active={identity,rowHash,row:{...chunk.fields},pieces:[],bytes:0,total:chunk.payload?.totalBytes??null};
      }
      if(active.identity!==identity||active.rowHash!==rowHash||active.total!==(chunk.payload?.totalBytes??null)||chunk.payload&&chunk.payload.offsetBytes!==active.bytes)throw Error('RESTORE_FRAGMENT_ORDER_INVALID');
      if(chunk.payload?.hex!==null&&chunk.payload) {active.pieces.push(Buffer.from(chunk.payload.hex,'hex'));active.bytes+=chunk.payload.byteLength;}
      if(chunk.rowComplete) {
        if(payloadColumn) {
          if(active.total===null)active.row[payloadColumn]=null;
          else {
            if(active.bytes!==active.total)throw Error('RESTORE_PAYLOAD_LENGTH_MISMATCH');
            active.row[payloadColumn]=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(active.pieces));
          }
        }
        const row=active.row,names=spec.columns.map(([c])=>c),where=spec.primaryKey.map(c=>quote(c)+'=?').join(' AND '),values=spec.primaryKey.map(c=>row[c]);
        const old=db.prepare('SELECT '+names.map(quote).join(',')+' FROM '+quote(spec.table)+' WHERE '+where).get(...values);
        if(old) {if(duplicate!=='verify-identical'||canonical({...old})!==canonical(row))throw Error('RESTORE_DUPLICATE_ROW');}
        else db.prepare('INSERT INTO '+quote(spec.table)+' ('+names.map(quote).join(',')+') VALUES ('+names.map(()=>'?').join(',')+')').run(...names.map(c=>row[c]));
        const readback=db.prepare('SELECT '+names.map(quote).join(',')+' FROM '+quote(spec.table)+' WHERE '+where).get(...values);
        if(canonical({...readback})!==canonical(row))throw Error('RESTORE_READBACK_MISMATCH');
        keys.add(identity);count++;active=null;
      }
    }
    if(active||count!==fields.recordCount||count!==h.expectedRecordCount||index!==fields.chunkCount||fields.chunkSha256.algorithm!=='sha256-chain-v1'||chain!==fields.chunkSha256.root)throw Error('RESTORE_MANIFEST_COUNT_OR_CHAIN_MISMATCH');
    if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok'||db.prepare('PRAGMA foreign_key_check').all().length)throw Error('RESTORE_INTEGRITY_FAILED');
    db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
  // This expanded manifest enumerates every chunk hash. Its own checksum is
  // deterministic; the server completion receipt retains the matching chain.
  const manifest=await sealManifest({...fields,serverManifestSha256:end.manifest.manifestSha256,chunkSha256:hashes,checksumChainRoot:chain});
  return {rows:count,chunks:index,consistency:fields.consistency,manifest,productionBackupVerified:false};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const [dir,target]=process.argv.slice(2);
  if(!dir||!target||target===':memory:'||existsSync(target))throw Error('Usage: node scripts/market-export-restore.mjs PRIVATE_EXPORT_DIR NEW_LOCAL_DB_PATH (target must not exist)');
  // CLI deliberately refuses to restore into any pre-existing database.
  process.umask(0o077);
  const parse=name=>{const p=join(dir,name);if(statSync(p).size>80000)throw Error('RESTORE_INPUT_FILE_LIMIT');return JSON.parse(readFileSync(p,'utf8'));};
  const names=readdirSync(dir).filter(f=>/^\d{6}\.json$/.test(f)).sort();
  if(names.length>EXPORT_LIMITS.chunks)throw Error('RESTORE_CHUNK_LIMIT');
  const packets={*[Symbol.iterator](){for(const name of names)yield parse(name);}};
  const db=new DatabaseSync(target);
  try {
    const result=await restoreExport(parse('start.json'),packets,parse('complete.json'),db);
    writeFileSync(target+'.manifest.json',canonical(result.manifest)+'\n',{mode:0o600,flag:'wx'});
    chmodSync(target,0o600);
    console.log(JSON.stringify({rows:result.rows,chunks:result.chunks,consistency:result.consistency,manifestSha256:result.manifest.manifestSha256,productionBackupVerified:false}));
  } finally {db.close();}
}
