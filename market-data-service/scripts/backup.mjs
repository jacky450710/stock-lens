// Local/offline only. Keys stay in caller memory; no cloud or production credentials.
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync,openSync,closeSync,constants,unlinkSync} from 'node:fs';
import {privateBackupStore} from '../../scripts/private-market-backup-store.mjs';
import {canonical} from '../../lib/market-export-format.ts';
export const CORE_MARKET_TABLES=['jobs','publications','quote_versions','quotes','transaction_guards'];
export const MARKET_TABLES=[...CORE_MARKET_TABLES,'dataset_versions','dataset_records','dataset_jobs','dataset_publications','engine_state','access_windows','request_nonces'];
const hash=value=>createHash('sha256').update(value).digest('hex');
export function inspectDatabase(path) {
  const db=new DatabaseSync(path,{readOnly:true});
  try {
    if(db.prepare('SELECT COUNT(*) n FROM jobs WHERE lease_token IS NOT NULL OR lease_until<>0').get().n)throw Error('BACKUP_REQUIRES_NO_ACTIVE_LEASE');
    if(db.prepare('SELECT COUNT(*) n FROM transaction_guards').get().n)throw Error('BACKUP_GUARD_NOT_EMPTY');
    const schema=db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY type,name").all().filter(r=>MARKET_TABLES.includes(r.tbl_name));
    const present=MARKET_TABLES.filter(table=>schema.some(s=>s.type==='table'&&s.name===table));
    if(CORE_MARKET_TABLES.some(t=>!present.includes(t)))throw Error('BACKUP_CORE_SCHEMA_MISSING');
    if(present.includes('dataset_jobs')&&db.prepare('SELECT COUNT(*) n FROM dataset_jobs WHERE lease_token IS NOT NULL OR lease_until<>0').get().n)throw Error('BACKUP_REQUIRES_NO_ACTIVE_LEASE');
    const counts=Object.fromEntries(present.map(table=>[table,db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n]));
    const tableHashes=Object.fromEntries(present.map(table=>{
      const rows=db.prepare(`SELECT * FROM ${table} ORDER BY ${['quotes','dataset_records'].includes(table)?'version_id,ordinal':table==='publications'?'trade_date,provenance':table==='dataset_publications'?'dataset,trade_date':table==='transaction_guards'?'slot':table==='access_windows'?'role,window':table==='request_nonces'?'role,nonce':'id'}`).all().map(r=>({...r}));
      return [table,hash(canonical(rows))];
    }));
    const publications=db.prepare('SELECT v.id,v.trade_date,v.provenance,v.record_count,v.root_hash FROM publications p JOIN quote_versions v ON p.version_id=v.id ORDER BY v.id').all().map(r=>({...r}));
    for(const version of publications) {
      let chain='0'.repeat(64),i=0;
      for(const row of db.prepare('SELECT ordinal,payload,sha256 FROM quotes WHERE version_id=? ORDER BY ordinal').all(version.id)) {
        if(row.ordinal!==i++||hash(row.payload)!==row.sha256)throw Error('BACKUP_ROW_INVALID');
        chain=hash(chain+':'+row.sha256);
      }
      if(i!==version.record_count||chain!==version.root_hash)throw Error('BACKUP_VERSION_INVALID');
    }
    const datasetPublications=present.includes('dataset_publications')?db.prepare('SELECT v.id,v.dataset,v.trade_date,v.record_count,v.root_hash FROM dataset_publications p JOIN dataset_versions v ON v.id=p.version_id ORDER BY v.id').all().map(r=>({...r})):[];
    for(const v of datasetPublications){let chain='0'.repeat(64),count=0;for(const r of db.prepare('SELECT ordinal,payload,sha256 FROM dataset_records WHERE version_id=? ORDER BY ordinal').all(v.id)){if(r.ordinal!==count++||hash(r.payload)!==r.sha256)throw Error('BACKUP_ROW_INVALID');chain=hash(chain+':'+r.sha256);}if(count!==v.record_count||chain!==v.root_hash)throw Error('BACKUP_VERSION_INVALID');}
    return {schema,schemaHash:hash(canonical(schema)),counts,tableHashes,publications,...(present.includes('dataset_publications')?{datasetPublications}:{} )};
  } finally {db.close();}
}
export async function encryptSqlBackup({sqlPath,directory,key,exportId,inventory}) {
  const sql=readFileSync(sqlPath); // Offline local process, never a Worker allocation.
  if(!sql.length||sql.length>32*1024*1024)throw Error('OFFLINE_SQL_SIZE_LIMIT');
  if(hash(canonical(inventory.schema))!==inventory.schemaHash)throw Error('BACKUP_SCHEMA_HASH_INVALID');
  const store=privateBackupStore(directory,key,exportId),chunks=[];
  for(let offset=0;offset<sql.length;offset+=32768) {
    const data=sql.subarray(offset,offset+32768),index=chunks.length,name=String(index).padStart(6,'0')+'.json';
    const receipt=await store.put(name,{index,byteLength:data.length,hex:data.toString('hex')});
    chunks.push({index,name,byteLength:data.length,sha256:hash(data),receipt});
  }
  const fields={protocol:'stock-lens-local-sql-backup-v2',source:'independent-local-D1',binding:'MARKET_DB',tables:Object.keys(inventory.counts),exportId,exportedAt:new Date().toISOString(),consistency:'verified-local-quiescent',sqlBytes:sql.length,sqlSha256:hash(sql),chunkCount:chunks.length,chunks,inventory};
  const manifest={...fields,manifestSha256:hash(canonical(fields))};
  const receipt=await store.put('manifest.json',manifest);
  // Only encrypted objects are persisted to directory. Receipt contains no content/key.
  return {exportId,receipt,manifestSha256:manifest.manifestSha256,chunkCount:chunks.length,sqlBytes:sql.length};
}
export async function restoreSqlBackup({directory,key,exportId,receipt,destination}) {
  const store=privateBackupStore(directory,key,exportId),manifest=await store.get('manifest.json',receipt),{manifestSha256,...fields}=manifest;
  if(fields.protocol!=='stock-lens-local-sql-backup-v2'||fields.exportId!==exportId||hash(canonical(fields))!==manifestSha256||!Array.isArray(fields.tables)||fields.tables.some(t=>!MARKET_TABLES.includes(t))||CORE_MARKET_TABLES.some(t=>!fields.tables.includes(t))||fields.chunkCount!==fields.chunks.length||fields.sqlBytes>32*1024*1024)throw Error('BACKUP_MANIFEST_INVALID');
  const parts=[];
  for(let index=0;index<fields.chunks.length;index++) {
    const c=fields.chunks[index];if(c.index!==index||c.name!==String(index).padStart(6,'0')+'.json')throw Error('BACKUP_CHUNK_ORDER_INVALID');
    const object=await store.get(c.name,c.receipt),data=Buffer.from(object.hex,'hex');
    if(object.index!==index||data.length!==object.byteLength||data.length!==c.byteLength||hash(data)!==c.sha256)throw Error('BACKUP_CHUNK_INVALID');
    parts.push(data);
  }
  const sql=Buffer.concat(parts);
  if(sql.length!==fields.sqlBytes||hash(sql)!==fields.sqlSha256)throw Error('BACKUP_SQL_HASH_INVALID');
  const text=new TextDecoder('utf-8',{fatal:true}).decode(sql);
  if(/\b(?:ATTACH|DETACH|VACUUM|load_extension|writefile|readfile)\b/i.test(text))throw Error('BACKUP_SQL_UNSAFE');
  // Never overwrite or merge a database; a repeat restore must use a new destination.
  const fd=openSync(destination,constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY|constants.O_NOFOLLOW,0o600);closeSync(fd);
  try {
    const db=new DatabaseSync(destination,{allowExtension:false});
    try {
      db.exec(text);
      // Wrangler's table-filtered SQL export omits triggers (and some indexes).
      // The authenticated manifest retains exact allowlisted DDL. Recreate only
      // missing objects after restoring rows, before making the restored DB usable.
      if(hash(canonical(fields.inventory.schema))!==fields.inventory.schemaHash)throw Error('BACKUP_SCHEMA_HASH_INVALID');
      for(const object of fields.inventory.schema) {
        if(!MARKET_TABLES.includes(object.tbl_name)||!['table','index','trigger'].includes(object.type))throw Error('BACKUP_SCHEMA_SCOPE_INVALID');
        const existing=db.prepare('SELECT sql FROM sqlite_schema WHERE name=?').get(object.name);
        if(!existing) {
          if(object.type==='table'||/\b(?:ATTACH|DETACH|VACUUM|load_extension|writefile|readfile)\b/i.test(object.sql))throw Error('BACKUP_SCHEMA_RESTORE_INVALID');
          db.exec(object.sql);
        }
      }
      const unexpected=db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().filter(r=>!MARKET_TABLES.includes(r.name));
      if(unexpected.length)throw Error('BACKUP_RESTORE_SCOPE_INVALID');
    } finally {db.close();}
    const actual=inspectDatabase(destination);
    if(!('datasetPublications' in fields.inventory))delete actual.datasetPublications;
    for(const table of Object.keys(actual.counts))if(!fields.tables.includes(table)){delete actual.counts[table];delete actual.tableHashes[table];}
    actual.schema=actual.schema.filter(s=>fields.tables.includes(s.tbl_name));actual.schemaHash=hash(canonical(actual.schema));
    if(canonical(actual)!==canonical(fields.inventory))throw Error('BACKUP_RESTORE_INVENTORY_MISMATCH');
    return {manifestSha256,inventory:actual,sqlBytes:sql.length,chunkCount:parts.length};
  } catch(error) {unlinkSync(destination);throw error;}
}
