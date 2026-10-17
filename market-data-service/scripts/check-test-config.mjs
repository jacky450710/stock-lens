// Pure filesystem/config checks. No Worker, D1, migration or network API calls.
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const service=resolve(import.meta.dirname,'..');
export async function readConfigs() {
  // Keep Wrangler's local logs/cache out of the user's home; do not load .dev.vars.
  const runtime=resolve(service,'.local/config-check');mkdirSync(runtime,{recursive:true,mode:0o700});
  process.env.WRANGLER_SEND_METRICS='false';process.env.WRANGLER_WRITE_LOGS='false';
  process.env.WRANGLER_LOG_PATH=runtime;process.env.XDG_CONFIG_HOME=runtime;
  const {unstable_readConfig}=await import('wrangler');
  const config=resolve(service,'wrangler.jsonc');
  return {local:unstable_readConfig({config}),test:unstable_readConfig({config,env:'test'})};
}
export function checkPolicy({local,test}) {
  const fail=code=>{throw Error(code);};
  if(test.name!=='stock-lens-market-data-test'||local.name===test.name)fail('TEST_NAMESPACE_INVALID');
  if(test.workers_dev!==false||test.preview_urls!==false||test.routes?.length)fail('TEST_PUBLIC_ROUTE_ENABLED');
  if(test.triggers?.crons?.length||local.triggers?.crons?.length)fail('CRON_MUST_REMAIN_DISABLED');
  for(const key of ['SERVICE_ENABLED','ALLOW_FIXTURES','ALLOW_OFFICIAL_FETCH'])if(test.vars?.[key]!=='0')fail('TEST_SERVICE_MUST_REMAIN_DISABLED');
  if(Object.keys(test.vars||{}).some(k=>/KEY|TOKEN|SECRET|PASSWORD/.test(k)))fail('NO_SECRET_CONFIGURATION_ALLOWED');
  if(test.d1_databases?.length!==1)fail('TEST_BINDING_COUNT_INVALID');
  const db=test.d1_databases[0];
  if(db.binding!=='MARKET_DB'||db.database_name!=='stock-lens-market-test'||db.remote!==false||db.migrations_dir!=='migrations')fail('TEST_BINDING_INVALID');
  if(local.d1_databases?.[0]?.database_id!=='00000000-0000-0000-0000-000000000001'||db.database_id===local.d1_databases[0].database_id)fail('LOCAL_TEST_TARGET_MIXED');
  return {binding:db.binding,databaseName:db.database_name,databaseId:db.database_id,
    idFormatValid:/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(db.database_id||''),
    wranglerSchema:'pass',cron:'disabled',service:'disabled',remoteWrite:'not run',migration:'not run',deployment:'not run'};
}
export function requireValidTarget(report) {
  if(!report.idFormatValid)throw Error('TEST_DATABASE_ID_INVALID_UUID');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const report=checkPolicy(await readConfigs());
    console.log(JSON.stringify({...report,targetReady:report.idFormatValid?'format valid; remote ownership not queried':'blocked: owner must supply complete UUID'},null,2));
    requireValidTarget(report);
  } catch(error) {console.error(error.message);process.exitCode=2;}
}
