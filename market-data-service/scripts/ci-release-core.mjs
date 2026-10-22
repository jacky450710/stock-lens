// Pure release primitives. No credentials, network or remote mutation on import.
import {createHash,createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,statSync} from 'node:fs';
export const TARGET=Object.freeze({account:'f3daff96c8ef17ca3dc70c3ef051546e',worker:'stock-lens-market-data-test',databaseId:'bdcfcca3-b13e-4fd4-95aa-62d370a53565',databaseName:'stock-lens-market-test',origin:'https://stock-lens-market-data-test.jacky450710.workers.dev'});
export const ALLOWED_TABLES=new Set(['jobs','publications','quote_versions','quotes','transaction_guards','access_windows','request_nonces','d1_migrations','dataset_versions','dataset_records','dataset_jobs','dataset_publications','engine_state']);
export const sha=x=>createHash('sha256').update(x).digest('hex');
export const canonical=x=>x===null||typeof x!=='object'?JSON.stringify(x):Array.isArray(x)?'['+x.map(canonical).join(',')+']':'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';
export function validateContext(env){
 if(env.GITHUB_ACTIONS!=='true'||env.GITHUB_REPOSITORY!=='jacky450710/stock-lens'||env.GITHUB_EVENT_NAME!=='workflow_dispatch'||env.GITHUB_REF!=='refs/heads/feature/market-daily-engine-acceptance'||!/^\d+$/.test(env.GITHUB_RUN_ID||'')||env.GITHUB_RUN_ATTEMPT!=='1'||!/^[a-f0-9]{40}$/.test(env.GITHUB_SHA||''))throw Error('RELEASE_CONTEXT_REFUSED');
 return {sha:env.GITHUB_SHA,runId:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT};
}
export function validateRemoteIdentity(database,settings,schedules,deployment){
 if(database?.uuid!==TARGET.databaseId||database.name!==TARGET.databaseName)throw Error('REMOTE_D1_IDENTITY_MISMATCH');
 if(!settings||!Array.isArray(settings.bindings)||!Array.isArray(schedules?.schedules)||schedules.schedules.length)throw Error('REMOTE_BINDING_OR_CRON_UNVERIFIED');
 let d1=0;const secretNames=[];
 const flags=new Set(['SERVICE_ENABLED','ALLOW_FIXTURES','ALLOW_OFFICIAL_FETCH','TEST_SCHEDULE_ENABLED','TEST_SCHEDULE_UNTIL','DAILY_UPDATE_ENABLED','DATASET_ENGINE_ENABLED','ENGINE_SCHEDULE_ENABLED','CI_ACCESS_UNTIL']);
 for(const b of settings.bindings){
  if(b.type==='d1'&&b.name==='MARKET_DB'&&b.id===TARGET.databaseId){d1++;continue;}
  if(b.type==='secret_text'&&['ADMIN_KEY','READER_KEY','UPDATER_KEY','CI_READER_KEY','CI_UPDATER_KEY'].includes(b.name)){secretNames.push(b.name);continue;}
  if(b.type==='plain_text'&&flags.has(b.name)){
   if((b.name==='ALLOW_FIXTURES'||['TEST_SCHEDULE_ENABLED','DAILY_UPDATE_ENABLED','ENGINE_SCHEDULE_ENABLED'].includes(b.name))&&b.text!=='0')throw Error('REMOTE_SCHEDULE_FLAG_ENABLED');
   continue;
  }
  throw Error('UNAUTHORIZED_REMOTE_BINDING');
 }
 if(d1!==1||!secretNames.includes('ADMIN_KEY')||!secretNames.includes('READER_KEY'))throw Error('REQUIRED_REMOTE_BINDING_MISSING');
 if(!Array.isArray(deployment?.versions)||deployment.versions.length!==1||deployment.versions[0].percentage!==100||!/^[a-f0-9-]{36}$/.test(deployment.versions[0].version_id||''))throw Error('SINGLE_PREVIOUS_VERSION_REQUIRED');
 return {previousVersion:deployment.versions[0].version_id,secretNames:secretNames.sort()};
}
const MAGIC=Buffer.from('SLBK0001');
function keyBytes(key){if(!/^[a-f0-9]{64}$/i.test(key||''))throw Error('BACKUP_KEY_256BIT_HEX_REQUIRED');return Buffer.from(key,'hex');}
export function encryptBackup(payload,key){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',keyBytes(key),iv);cipher.setAAD(MAGIC);
 const plain=Buffer.from(canonical(payload));if(plain.length>48*1024*1024)throw Error('BACKUP_SIZE_LIMIT');
 return Buffer.concat([MAGIC,iv,cipher.update(plain),cipher.final(),cipher.getAuthTag()]);
}
export function decryptBackup(blob,key){
 if(blob.length<37||blob.length>48*1024*1024+36||!blob.subarray(0,8).equals(MAGIC))throw Error('ENCRYPTED_BACKUP_FORMAT_INVALID');
 const decipher=createDecipheriv('aes-256-gcm',keyBytes(key),blob.subarray(8,20));decipher.setAAD(MAGIC);decipher.setAuthTag(blob.subarray(-16));
 try{return JSON.parse(Buffer.concat([decipher.update(blob.subarray(20,-16)),decipher.final()]).toString('utf8'));}catch{throw Error('BACKUP_AUTHENTICATION_FAILED');}
}
export function inventory(path){
 const db=new DatabaseSync(path,{readOnly:true});try{
  const schema=db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' ORDER BY type,name").all().map(r=>({...r}));
  if(schema.some(r=>!ALLOWED_TABLES.has(r.tbl_name)||!['table','index','trigger'].includes(r.type)))throw Error('BACKUP_SCHEMA_SCOPE_INVALID');
  const counts={},tableHashes={};
  for(const {name} of schema.filter(r=>r.type==='table')){
   const digest=createHash('sha256');let count=0;digest.update('[');
   const info=db.prepare(`PRAGMA table_info("${name}")`).all();
   const keys=info.filter(c=>c.pk).sort((a,b)=>a.pk-b.pk);
   const order=(keys.length?keys:info).map(c=>'"'+c.name.replaceAll('"','""')+'"').join(',');
   for(const row of db.prepare(`SELECT * FROM "${name}" ORDER BY ${order}`).iterate()){
    const value=canonical({...row});if(Buffer.byteLength(value)>8*1024*1024||++count>100000)throw Error('BACKUP_TABLE_RESOURCE_LIMIT');
    if(count>1)digest.update(',');digest.update(value);
   }
   digest.update(']');counts[name]=count;tableHashes[name]=digest.digest('hex');
  }
  for(const name of ['jobs','dataset_jobs'])if(Object.hasOwn(counts,name)&&db.prepare(`SELECT COUNT(*) n FROM ${name} WHERE lease_until>unixepoch()`).get().n)throw Error('ACTIVE_LEASE_STOP_BEFORE_MIGRATION');
  if(counts.transaction_guards)throw Error('ACTIVE_TRANSACTION_GUARD');
  const publications=[];
  for(const [table,versions,records] of [['publications','quote_versions','quotes'],['dataset_publications','dataset_versions','dataset_records']]){
   if(!Object.hasOwn(counts,table))continue;
   for(const v of db.prepare(`SELECT v.* FROM ${table} p JOIN ${versions} v ON v.id=p.version_id ORDER BY v.id`).iterate()){
    let chain='0'.repeat(64),n=0;
    for(const row of db.prepare(`SELECT ordinal,payload,sha256 FROM ${records} WHERE version_id=? ORDER BY ordinal`).iterate(v.id)){
     if(row.ordinal!==n++||sha(row.payload)!==row.sha256)throw Error('BACKUP_PUBLICATION_ROW_INVALID');chain=sha(chain+':'+row.sha256);
    }
    if(n!==v.record_count||chain!==v.root_hash||v.status!=='published')throw Error('BACKUP_PUBLICATION_ROOT_INVALID');
    publications.push({dataset:v.dataset??'TWSE:price',date:v.trade_date,generation:v.id,count:n,rootHash:chain});
   }
  }
  if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok'||db.prepare('PRAGMA foreign_key_check').all().length)throw Error('BACKUP_INTEGRITY_INVALID');
  return {schema,counts,tableHashes,publications,schemaHash:sha(canonical(schema))};
 }finally{db.close();}
}
export function validateManifest(payload,context,{recovery=false,now=Date.now(),expectedCipherHash,cipher}={}){
 const {manifest,manifestHash,sqlBase64}=payload||{};
 if(!manifest||manifest.protocol!=='stock-lens-ci-test-backup-v1'||sha(canonical(manifest))!==manifestHash||manifest.account!==TARGET.account||manifest.databaseId!==TARGET.databaseId||manifest.worker!==TARGET.worker||manifest.sourceSha!==context.sha||manifest.runId!==context.runId||!Number.isFinite(Date.parse(manifest.createdAt)))throw Error('BACKUP_MANIFEST_SCOPE_INVALID');
 const age=now-Date.parse(manifest.createdAt);if(age<0||age>(recovery?6*86400000:30*60000))throw Error('BACKUP_PROOF_EXPIRED');
 if(!/^[A-Za-z0-9_-]{10,200}$/.test(manifest.bookmark||'')||!/^[a-f0-9-]{36}$/.test(manifest.previousVersion||''))throw Error('BACKUP_RECOVERY_POINT_INVALID');
 if((!recovery||expectedCipherHash)&&(!/^[a-f0-9]{64}$/.test(expectedCipherHash||'')||!cipher||sha(cipher)!==expectedCipherHash))throw Error('CIPHER_DIGEST_MISMATCH');
 const sql=Buffer.from(sqlBase64||'','base64');if(sql.length>32000000||sql.length!==manifest.sqlBytes||sha(sql)!==manifest.sqlSha256)throw Error('BACKUP_SQL_HASH_INVALID');
 return {manifest,sql};
}
export function assertMigrationScope(rows,files){
 if(!Array.isArray(rows))throw Error('MIGRATION_BASELINE_UNVERIFIED');
 const applied=rows.map(r=>r.name);
 if(!Array.isArray(rows)||new Set(applied).size!==applied.length||applied.some(n=>!['0001_market.sql','0002_transaction_guards.sql','0003_dataset_publications.sql'].includes(n))||!['0001_market.sql','0002_transaction_guards.sql'].every(n=>applied.includes(n)))throw Error('MIGRATION_BASELINE_UNVERIFIED');
 if(files.join(',')!=='0001_market.sql,0002_transaction_guards.sql,0003_dataset_publications.sql')throw Error('UNAUTHORIZED_PENDING_MIGRATION');
 return {pending:applied.includes('0003_dataset_publications.sql')?[]:['0003_dataset_publications.sql']};
}
export function readCipher(path){if(statSync(path).size>48*1024*1024+36)throw Error('BACKUP_SIZE_LIMIT');return readFileSync(path);}
