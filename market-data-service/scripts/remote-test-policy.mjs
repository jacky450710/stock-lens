import ts from 'typescript';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
export function checkRemoteTest(raw,environment){
  const fail=code=>{throw Error(code);};
  if(environment!=='test')fail('EXPLICIT_TEST_ENV_REQUIRED');
  const only=(object,keys)=>{if(!object||Object.keys(object).some(k=>!keys.includes(k)))fail('UNAUTHORIZED_CONFIG_OPTION');};
  only(raw,['$schema','name','main','compatibility_date','workers_dev','preview_urls','vars','triggers','env']);
  if(raw.name!=='stock-lens-market-data-remote-refuse-default'||raw.main!=='src/index.ts'||raw.compatibility_date!=='2026-04-01'||raw.workers_dev!==false||raw.preview_urls!==false)fail('DEFAULT_ENV_FORBIDDEN');
  only(raw.env,['test']);const t=raw.env.test;
  only(t,['account_id','name','workers_dev','preview_urls','vars','triggers','d1_databases']);
  if(t.account_id!=='f3daff96c8ef17ca3dc70c3ef051546e'||t.name!=='stock-lens-market-data-test')fail('TEST_IDENTITY_MISMATCH');
  if(t.workers_dev!==true||t.preview_urls!==false)fail('TEST_URL_POLICY_INVALID');
  for(const c of [raw,t]){
    only(c.vars,['SERVICE_ENABLED','ALLOW_FIXTURES','ALLOW_OFFICIAL_FETCH','TEST_SCHEDULE_ENABLED']);
    if(Object.keys(c.vars).length!==4||Object.values(c.vars).some(x=>x!=='0'))fail('DEFAULT_FLAGS_NOT_DISABLED');
    only(c.triggers,['crons']);if(!Array.isArray(c.triggers.crons)||c.triggers.crons.length)fail('CRON_MUST_BE_DISABLED');
  }
  if(!Array.isArray(t.d1_databases)||t.d1_databases.length!==1)fail('D1_SCOPE_INVALID');
  const d=t.d1_databases[0];only(d,['binding','database_name','database_id','migrations_dir']);
  if(d.binding!=='MARKET_DB'||d.database_name!=='stock-lens-market-test'||d.database_id!=='bdcfcca3-b13e-4fd4-95aa-62d370a53565'||d.migrations_dir!=='migrations')fail('D1_TARGET_MISMATCH');
  return {offlineConfig:'pass',environment:'test',account:t.account_id,worker:t.name,databaseId:d.database_id,publicHostname:'authenticated Worker API; not a public market feed',deployment:'not run',migration:'not run',cron:'disabled'};
}
export function readRemoteTest(){const parsed=ts.parseConfigFileTextToJson('wrangler.remote-test.jsonc',readFileSync(new URL('../wrangler.remote-test.jsonc',import.meta.url),'utf8'));if(parsed.error)throw Error('CONFIG_JSON_INVALID');return parsed.config;}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){if(process.argv.slice(2).join(' ')!=='--env test')throw Error('EXPLICIT_TEST_ENV_REQUIRED');console.log(JSON.stringify(checkRemoteTest(readRemoteTest(),'test'),null,2));}
