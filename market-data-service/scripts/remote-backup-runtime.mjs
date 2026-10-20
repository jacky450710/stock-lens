import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';

export const WRANGLER_VERSION='4.151.2';
export function npmEntry(execPath=process.execPath,find=spawnSync,exists=existsSync){
 const candidates=[resolve(dirname(execPath),'node_modules/npm/bin/npm-cli.js'),resolve(dirname(execPath),'../lib/node_modules/npm/bin/npm-cli.js')];
 const direct=candidates.find(exists);if(direct)return direct;
 if(process.platform==='win32'){
  const result=find('where.exe',['npm.cmd'],{encoding:'utf8',windowsHide:true});
  if(result.status===0)for(const path of result.stdout.trim().split(/\r?\n/))candidates.push(resolve(dirname(path),'node_modules/npm/bin/npm-cli.js'));
 }
 const entry=candidates.find(exists);if(!entry)throw Error('NPM_ENTRY_NOT_FOUND_NO_REMOTE_ACTION');return entry;
}
export function safeFailure(result,stage){
 const raw=String(result.stderr||'')+'\n'+String(result.stdout||'');
 const code=result.error?.code;
 let errorClass='WRANGLER_EXIT_NONZERO';
 if(code==='ENOENT')errorClass='EXECUTABLE_NOT_FOUND';
 else if(code==='ETIMEDOUT')errorClass='SUBPROCESS_TIMEOUT';
 else if(code==='ENOBUFS')errorClass='SUBPROCESS_OUTPUT_LIMIT';
 else if(code)errorClass='SUBPROCESS_START_FAILED';
 else if(/ENOTCACHED|cache mode is 'only-if-cached'|cache miss/i.test(raw))errorClass='PINNED_WRANGLER_NOT_CACHED';
 else if(/cannot find module|MODULE_NOT_FOUND|ERR_MODULE_NOT_FOUND/i.test(raw))errorClass='PACKAGE_ENTRY_NOT_FOUND';
 else if(/CONNECT[^\n]*403|tunnel[^\n]*403/i.test(raw))errorClass='PROXY_CONNECT_DENIED';
 else if(/authentication error|not authenticated|not logged in|invalid.*(?:token|credential)|expired.*(?:token|credential)/i.test(raw))errorClass='AUTHORIZATION_FAILED';
 else if(/no tables.*export|empty database.*export|nothing to export/i.test(raw))errorClass='EMPTY_DATABASE_EXPORT_REFUSED';
 else if(/certificate|CERT_|TLS|SSL/i.test(raw))errorClass='TLS_ERROR';
 else if(/ENOTFOUND|EAI_AGAIN/i.test(raw))errorClass='DNS_ERROR';
 else if(/ECONNRESET|ECONNREFUSED|fetch failed/i.test(raw))errorClass='NETWORK_ERROR';
 else if(/cancelled|canceled|not exporting/i.test(raw))errorClass='OPERATION_CANCELLED';
 const signals=new Set(['SIGTERM','SIGKILL','SIGINT','SIGABRT']);
 return {event:'remote_test_operation_failed',stage,exitCode:Number.isInteger(result.status)?result.status:null,signal:signals.has(result.signal)?result.signal:null,errorClass};
}
export function requireProcessSuccess(result,stage){
 if(result.status!==0||result.error){const error=new Error('REMOTE_TEST_OPERATION_STOPPED');error.diagnostic=safeFailure(result,stage);throw error;}
 return result.stdout||'';
}
export function parseReadonlyQuery(output){
 let parsed;try{parsed=JSON.parse(output);}catch{throw Error('READONLY_QUERY_JSON_INVALID');}
 const results=Array.isArray(parsed)?parsed:[parsed];
 if(!results.length||results.some(r=>r?.success!==true||!Array.isArray(r.results)))throw Error('READONLY_SCHEMA_QUERY_FAILED');
 if(results.some(r=>r.meta?.changed_db===true||Number(r.meta?.rows_written||0)>0||r.changed_db===true||Number(r.rows_written||0)>0))throw Error('UNEXPECTED_READONLY_WRITE_REPORTED');
 return results;
}
export function wranglerInvocation(npm,args){
 // Node -> npm CLI -> pinned cached Wrangler. No .cmd/shell quoting, project
 // Wrangler 4.92 substitution, token arguments or npm registry requests.
 return [npm,'exec','--offline','--yes','--package=wrangler@'+WRANGLER_VERSION,'--','wrangler',...args];
}
export function assertBackupReceipt(r,policy,encrypted,{now=Date.now()}={}){
 const age=now-Date.parse(r.createdAt);
 if(r.protocol!=='stock-lens-test-backup-v2'||r.exportVerified!==true||r.schemaUnchanged!==true||r.dpapiReadback!==true||r.databaseId!==policy.databaseId||r.account!==policy.account||r.localRestore!=='pass'||!Number.isFinite(age)||age<0||age>1800000||!/^before-\d+\.dpapi$/.test(r.file)||createHash('sha256').update(encrypted).digest('hex')!==r.encryptedSha256)throw Error('FRESH_VERIFIED_TEST_BACKUP_REQUIRED');
 return r;
}
export function isInternal(name){return name.startsWith('sqlite_')||name.startsWith('_cf_');}
export function restoreExport(sql,schema,path){
 if(sql.length>32000000||/\b(?:ATTACH|DETACH|VACUUM|load_extension|writefile|readfile)\b/i.test(sql.toString('utf8')))throw Error('EXPORT_RESTORE_SCOPE_REJECTED');
 const db=new DatabaseSync(path,{allowExtension:false}),missingDdl=[];
 try{
  db.exec('PRAGMA foreign_keys=OFF');db.exec(sql.toString('utf8'));
  for(const object of schema){
   if(!['table','index','trigger'].includes(object.type))throw Error('BACKUP_SCHEMA_SCOPE_INVALID');
   if(!db.prepare('SELECT name FROM sqlite_schema WHERE name=?').get(object.name)){
    if(object.type==='table'||/\b(?:ATTACH|DETACH|VACUUM|load_extension|writefile|readfile)\b/i.test(object.sql))throw Error('BACKUP_SCHEMA_MISSING');
    db.exec(object.sql);missingDdl.push(object.sql+';');
   }
  }
  const restored=db.prepare('SELECT type,name,tbl_name FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY type,name').all().filter(r=>!isInternal(r.name));
  const expected=schema.map(({type,name,tbl_name})=>({type,name,tbl_name}));
  if(JSON.stringify(restored.map(r=>({...r})))!==JSON.stringify(expected))throw Error('RESTORED_SCHEMA_MISMATCH');
  const names=schema.filter(r=>r.type==='table').map(r=>r.name);
  const counts=Object.fromEntries(names.map(name=>[name,db.prepare('SELECT COUNT(*) n FROM "'+name.replaceAll('"','""')+'"').get().n]));
  if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok'||db.prepare('PRAGMA foreign_key_check').all().length)throw Error('ISOLATED_SQL_RESTORE_INVALID');
  // A real zero-byte official export is valid ONLY when both schemas are empty.
  // Never manufacture an export file following a failed/cancelled command.
  return {counts,emptyUserSchema:schema.length===0,backupSql:missingDdl.length?Buffer.from(sql.toString('utf8')+'\n'+missingDdl.join('\n')):sql};
 }finally{db.close();}
}
