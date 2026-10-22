import {spawnSync} from 'node:child_process';
import {existsSync,readFileSync} from 'node:fs';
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
// Parse JSON without ever retaining messages, URLs, notes, headers or stack traces.
export function cloudflareFailure(output){
 let value;try{value=JSON.parse(String(output));}catch{return null;}
 const envelopes=Array.isArray(value)?value:[value];
 const failures=envelopes.filter(v=>v&&typeof v==='object'&&(v.success===false||v.error||v.errors?.length));
 if(!failures.length)return null;
 const codes=[];
 for(const v of failures)for(const e of [...(Array.isArray(v.errors)?v.errors:[]),v.error].filter(Boolean)){
  codes.push(e.code);
  // Wrangler's JSON-friendly fatal errors can put [code: N] inside error text.
  // Extract only this fixed numeric marker, never return the text itself.
  const text=typeof e==='string'?e:typeof e.text==='string'?e.text:'';
  if(text.length<=65536)for(const match of text.matchAll(/\[code: (\d{1,8})\]/g))codes.push(Number(match[1]));
 }
 const apiCodes=[...new Set(codes.filter(n=>Number.isSafeInteger(n)&&n>=0&&n<=99999999))].slice(0,8);
 const statuses=failures.map(v=>v.status??v.statusCode).filter(n=>Number.isInteger(n)&&n>=400&&n<=599);
 return {errorClass:apiCodes.length?'CLOUDFLARE_API_ERROR':'WRANGLER_JSON_ERROR',apiCodes,httpStatus:statuses[0]??null};
}
export function safeFailure(result,stage,{elapsedMs}={}){
 const raw=String(result.stderr||'')+'\n'+String(result.stdout||'');
 const code=result.error?.code;
 let errorClass='WRANGLER_EXIT_NONZERO';
 if(code==='ENOENT')errorClass='EXECUTABLE_NOT_FOUND';
 else if(code==='ETIMEDOUT')errorClass='SUBPROCESS_TIMEOUT';
 else if(code==='ENOBUFS')errorClass='SUBPROCESS_OUTPUT_LIMIT';
 else if(code)errorClass='SUBPROCESS_START_FAILED';
 else if(Number.isInteger(result.status)&&(result.status>>>0)===0xc0000409)errorClass='WINDOWS_FAIL_FAST';
 else if(/ENOTCACHED|cache mode is 'only-if-cached'|cache miss/i.test(raw))errorClass='PINNED_WRANGLER_NOT_CACHED';
 else if(/cannot find module|MODULE_NOT_FOUND|ERR_MODULE_NOT_FOUND/i.test(raw))errorClass='PACKAGE_ENTRY_NOT_FOUND';
 else if(/CONNECT[^\n]*403|tunnel[^\n]*403/i.test(raw))errorClass='PROXY_CONNECT_DENIED';
 else if(/authentication error|not authenticated|not logged in|invalid.*(?:token|credential)|expired.*(?:token|credential)/i.test(raw))errorClass='AUTHORIZATION_FAILED';
 else if(/no tables.*export|empty database.*export|nothing to export/i.test(raw))errorClass='EMPTY_DATABASE_EXPORT_REFUSED';
 else if(/certificate|CERT_|TLS|SSL/i.test(raw))errorClass='TLS_ERROR';
 else if(/ENOTFOUND|EAI_AGAIN/i.test(raw))errorClass='DNS_ERROR';
 else if(/ECONNRESET|ECONNREFUSED|fetch failed/i.test(raw))errorClass='NETWORK_ERROR';
 else if(/cancelled|canceled|not exporting/i.test(raw))errorClass='OPERATION_CANCELLED';
 const api=cloudflareFailure(result.stdout)||cloudflareFailure(result.stderr);
 if(api&&errorClass==='WRANGLER_EXIT_NONZERO')errorClass=api.errorClass;
 const signals=new Set(['SIGTERM','SIGKILL','SIGINT','SIGABRT','SIGSEGV','SIGILL','SIGBUS','SIGFPE','SIGTRAP']);
 return {event:'remote_test_operation_failed',stage,exitCode:Number.isInteger(result.status)?result.status:null,
  exitCodeHex:Number.isInteger(result.status)?'0x'+(result.status>>>0).toString(16).padStart(8,'0').toUpperCase():null,
  signal:signals.has(result.signal)?result.signal:null,errorClass,
  apiCodes:api?.apiCodes??[],httpStatus:api?.httpStatus??null,
  stdoutBytes:Buffer.byteLength(result.stdout||''),stderrBytes:Buffer.byteLength(result.stderr||''),
  elapsedMs:Number.isFinite(elapsedMs)&&elapsedMs>=0?Math.round(elapsedMs):null,
  platform:process.platform,arch:process.arch,nodeVersion:process.version};
}
export function requireProcessSuccess(result,stage,timing){
 if(result.status!==0||result.error||cloudflareFailure(result.stdout)){const error=new Error('REMOTE_TEST_OPERATION_STOPPED');error.diagnostic=safeFailure(result,stage,timing);throw error;}
 return result.stdout||'';
}
// Accept only the numeric/ASCII diagnostic emitted by our child, never its raw output.
export function nestedFailure(stderr){
 for(const line of String(stderr||'').split(/\r?\n/).reverse()){
  let d;try{d=JSON.parse(line);}catch{continue;}
  if(d?.event!=='remote_test_operation_failed'||!/^[a-z0-9_-]{1,80}$/.test(d.stage)||!/^[A-Z0-9_]{1,80}$/.test(d.errorClass))continue;
  const safe=safeFailure({status:Number.isInteger(d.exitCode)?d.exitCode:null,signal:d.signal},d.stage,{elapsedMs:d.elapsedMs});
  safe.errorClass=d.errorClass;
  safe.apiCodes=Array.isArray(d.apiCodes)?d.apiCodes.filter(n=>Number.isSafeInteger(n)&&n>=0&&n<=99999999).slice(0,8):[];
  safe.httpStatus=Number.isInteger(d.httpStatus)&&d.httpStatus>=400&&d.httpStatus<=599?d.httpStatus:null;
  for(const k of ['stdoutBytes','stderrBytes'])safe[k]=Number.isSafeInteger(d[k])&&d[k]>=0?d[k]:null;
  for(const [k,pattern] of [['platform',/^(win32|linux|darwin)$/],['arch',/^(x64|arm64|ia32)$/],['nodeVersion',/^v\d+\.\d+\.\d+$/]])safe[k]=pattern.test(d[k]||'')?d[k]:null;
  return safe;
 }
 return null;
}
/** One bounded COUNT per allowlisted table; no UNION, retry or skipped table. */
export function verifyRemoteCounts(names,counts,query,allowed){
 if(!Array.isArray(names)||names.length>32||new Set(names).size!==names.length||
    names.some(n=>!allowed.has(n)||!/^[a-z][a-z0-9_]*$/.test(n))||
    Object.keys(counts).length!==names.length||names.some(n=>!Object.hasOwn(counts,n)||!Number.isSafeInteger(counts[n])||counts[n]<0))throw Error('EXPORT_COUNT_SCOPE_INVALID_STOP');
 for(const name of names){
  const envelopes=query(`SELECT '${name}' AS tableName,COUNT(*) AS n FROM "${name}"`,'counts-after-'+name);
  if(!Array.isArray(envelopes)||envelopes.length!==1||envelopes[0]?.success!==true||!Array.isArray(envelopes[0].results)||envelopes[0].results.length!==1)throw Error('EXPORT_COUNT_RESULT_INVALID_STOP');
  const result=envelopes[0],row=result.results[0];
  if(result.meta?.changed_db===true||Number(result.meta?.rows_written||0)>0||result.changed_db===true||Number(result.rows_written||0)>0)throw Error('UNEXPECTED_READONLY_WRITE_REPORTED');
  if(!row||typeof row!=='object'||row.tableName!==name||!Number.isSafeInteger(row.n)||row.n<0)throw Error('EXPORT_COUNT_RESULT_INVALID_STOP');
  if(row.n!==counts[name])throw Error('EXPORT_COUNT_MISMATCH_STOP');
 }
 return {tablesVerified:names.length,batchSize:1,countsVerified:true};
}
export function parseReadonlyQuery(output){
 let parsed;try{parsed=JSON.parse(output);}catch{throw Error('READONLY_QUERY_JSON_INVALID');}
 const results=Array.isArray(parsed)?parsed:[parsed];
 if(!results.length||results.some(r=>r?.success!==true||!Array.isArray(r.results)))throw Error('READONLY_SCHEMA_QUERY_FAILED');
 if(results.some(r=>r.meta?.changed_db===true||Number(r.meta?.rows_written||0)>0||r.changed_db===true||Number(r.rows_written||0)>0))throw Error('UNEXPECTED_READONLY_WRITE_REPORTED');
 return results;
}
export const TOOLING_DIR=resolve(import.meta.dirname,'../tooling');
export function pinnedWranglerEntry(directory=TOOLING_DIR){
 const pkg=resolve(directory,'node_modules/wrangler/package.json');
 let manifest;try{manifest=JSON.parse(readFileSync(pkg,'utf8'));}catch{throw Error('PINNED_WRANGLER_INSTALL_REQUIRED');}
 if(manifest.name!=='wrangler'||manifest.version!==WRANGLER_VERSION||manifest.bin?.wrangler!=='./bin/wrangler.js')throw Error('PINNED_WRANGLER_PACKAGE_MISMATCH');
 const entry=resolve(dirname(pkg),'bin/wrangler.js');
 if(!existsSync(entry))throw Error('PINNED_WRANGLER_ENTRY_MISSING');return entry;
}
// Explicit local setup only. No remote API, OAuth or key changes; no npx/PATH lookup.
export function ensurePinnedWrangler(){
 try{return pinnedWranglerEntry();}catch(e){if(e.message!=='PINNED_WRANGLER_INSTALL_REQUIRED')throw e;}
 const result=spawnSync(process.execPath,[npmEntry(),'ci','--prefix',TOOLING_DIR,'--no-audit','--no-fund'],
  {encoding:'utf8',timeout:300000,maxBuffer:16000000,windowsHide:true,shell:false});
 requireProcessSuccess(result,'toolchain-install');return pinnedWranglerEntry();
}
export function wranglerInvocation(entry,args){
 // Caller supplies only a version-verified CLI file. Node executes it directly;
 // npm exec cannot substitute the root project's Wrangler 4.92.0.
 if(!entry||!/[/\\]wrangler[/\\]bin[/\\]wrangler\.js$/.test(entry))throw Error('DIRECT_WRANGLER_ENTRY_REQUIRED');
 return [entry,...args];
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
