// Pure allowlist policy. Never imports Wrangler or reads credentials.
export const TARGET=Object.freeze({
  accountId:'f3daff96c8ef17ca3dc70c3ef051546e',worker:'stock-lens-market-data-test',
  database:'stock-lens-market-test',databaseId:'bdcfcca3-b13e-4fd4-95aa-62d370a53565',binding:'MARKET_DB',
  branch:'feature/stock-lens-market-test-config',baseline:'f31f5faa9f069344981936dfe335d51e65e2948b',
});
const fail=code=>{throw Error(code);};
function keys(object,allowed,code) {
  if(!object||Array.isArray(object)||typeof object!=='object')fail(code);
  if(Object.keys(object).some(k=>!allowed.includes(k)))fail(code);
}
function disabled(config) {
  if(config.workers_dev!==false||config.preview_urls!==false)fail('PUBLIC_URL_MUST_BE_DISABLED');
  keys(config.vars,['SERVICE_ENABLED','ALLOW_FIXTURES','ALLOW_OFFICIAL_FETCH'],'UNAUTHORIZED_VARS');
  for(const name of ['SERVICE_ENABLED','ALLOW_FIXTURES','ALLOW_OFFICIAL_FETCH'])if(config.vars[name]!=='0')fail('FEATURE_FLAGS_MUST_BE_ZERO');
  if(config.triggers!==undefined) {
    keys(config.triggers,['crons'],'UNAUTHORIZED_TRIGGER');
    if(!Array.isArray(config.triggers.crons)||config.triggers.crons.length)fail('CRON_MUST_BE_EMPTY');
  }
}
function database(config,expectedName,expectedId) {
  if(!Array.isArray(config.d1_databases)||config.d1_databases.length!==1)fail('D1_BINDING_COUNT_INVALID');
  const db=config.d1_databases[0];
  keys(db,['binding','database_name','database_id','remote','migrations_dir'],'UNAUTHORIZED_D1_OPTION');
  if(db.binding!==TARGET.binding||db.database_name!==expectedName||db.database_id!==expectedId||db.remote!==false||db.migrations_dir!=='migrations')fail('D1_TARGET_MISMATCH');
}
export function checkDeploymentPlanConfig(raw,environment) {
  if(environment!=='test')fail('EXPLICIT_TEST_ENV_REQUIRED');
  // Unknown keys fail closed: routes/domains, assets/run_worker_first, build hooks,
  // queues/workflows, unsafe bindings, extra resources and new envs are not allowed.
  keys(raw,['$schema','name','main','compatibility_date','workers_dev','preview_urls','vars','d1_databases','observability','triggers','env'],'UNAUTHORIZED_ROOT_OPTION');
  if(raw.$schema!=='../node_modules/wrangler/config-schema.json'||raw.main!=='src/index.ts'||raw.name!=='stock-lens-market-data-phase1-local'||raw.compatibility_date!=='2026-04-01')fail('ROOT_CONFIG_CHANGED');
  if(raw.observability!==undefined) {
    keys(raw.observability,['enabled'],'UNAUTHORIZED_OBSERVABILITY_OPTION');
    if(typeof raw.observability.enabled!=='boolean')fail('OBSERVABILITY_INVALID');
  }
  disabled(raw);database(raw,'stock-lens-phase1-local-only','00000000-0000-0000-0000-000000000001');
  keys(raw.env,['test'],'UNAUTHORIZED_ENVIRONMENT');
  if(!Object.hasOwn(raw.env,'test'))fail('EXPLICIT_TEST_ENV_REQUIRED');
  const config=raw.env.test;
  keys(config,['name','account_id','workers_dev','preview_urls','vars','triggers','d1_databases'],'UNAUTHORIZED_TEST_OPTION');
  if(!Object.hasOwn(config,'account_id')||config.account_id!==TARGET.accountId)fail('ACCOUNT_TARGET_MISMATCH');
  if(config.name!==TARGET.worker)fail('WORKER_TARGET_MISMATCH');
  disabled(config);database(config,TARGET.database,TARGET.databaseId);
  if(!config.triggers||!Array.isArray(config.triggers.crons))fail('EXPLICIT_EMPTY_CRON_REQUIRED');
  return {environment:'test',...TARGET,offlineReady:true,deploymentReady:false,
    remoteOwnership:'owner-reported',remoteApiVerification:'not performed',
    service:'disabled',fixtures:'disabled',officialFetch:'disabled',cron:'disabled',
    publicUrls:'disabled',migration:'not run',remoteWrite:'not run',deployment:'not run'};
}
