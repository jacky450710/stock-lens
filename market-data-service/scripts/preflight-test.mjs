// Offline deployment boundary report. No authentication, Cloudflare API or mutations.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
import {readConfigs,checkPolicy,requireValidTarget} from './check-test-config.mjs';
export function checkPreflight(configs,raw) {
  const config=checkPolicy(configs);requireValidTarget(config);
  if(config.databaseId!=='bdcfcca3-b13e-4fd4-95aa-62d370a53565')throw Error('TEST_DATABASE_TARGET_MISMATCH');
  if(raw.build?.command||raw.env?.test?.build?.command)throw Error('IMPLICIT_BUILD_HOOK_NOT_ALLOWED');
  const explicit=Object.hasOwn(raw.env?.test||{},'account_id');
  const pinned=explicit&&/^[a-f0-9]{32}$/i.test(raw.env.test.account_id||'')&&raw.env.test.account_id===configs.test.account_id;
  const ownerMatch=pinned&&raw.env.test.account_id==='f3daff96c8ef17ca3dc70c3ef051546e';
  const offlineBlockedReasons=[...(!pinned?['INDEPENDENT_TEST_ACCOUNT_ID_NOT_PINNED']:[]),
    ...(pinned&&!ownerMatch?['TEST_ACCOUNT_ID_MISMATCH']:[])];
  return {...config,workerName:configs.test.name,accountId:raw.env?.test?.account_id??null,
    accountExplicitlyPinned:Boolean(pinned),accountMatchesOwnerReport:Boolean(ownerMatch),
    accountOwnership:ownerMatch?'owner-reported':'not verified',d1Ownership:ownerMatch?'owner-reported':'not verified',
    workerNameAvailability:ownerMatch?'owner-reported':'not verified',
    workerNameOwnerReport:ownerMatch?'no same-name Worker in the specified account':null,
    remoteApiVerification:'not performed',ownerReportPhase:'Phase 2B-2',
    cloudflareAuthentication:'not verified online',appSecrets:'not required while SERVICE_ENABLED=0',
    offlineReady:Boolean(ownerMatch),offlinePreflight:ownerMatch?'pass':'blocked',offlineBlockedReasons,
    deploymentReady:false,deploymentBlockedReasons:[
      'CLOUDFLARE_DEPLOYMENT_CHANNEL_NOT_VERIFIED','REMOTE_API_VERIFICATION_NOT_PERFORMED','DEPLOYMENT_NOT_AUTHORIZED'],
    blockedReasons:[...offlineBlockedReasons,'CLOUDFLARE_DEPLOYMENT_CHANNEL_NOT_VERIFIED',
      'REMOTE_API_VERIFICATION_NOT_PERFORMED','DEPLOYMENT_NOT_AUTHORIZED']};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const path=resolve(import.meta.dirname,'../wrangler.jsonc');
    const parsed=ts.parseConfigFileTextToJson(path,readFileSync(path,'utf8'));
    if(parsed.error)throw Error('CONFIG_JSONC_INVALID');
    const report=checkPreflight(await readConfigs(),parsed.config);
    console.log(JSON.stringify(report,null,2));
    // Exit success means OFFLINE configuration only. Never permission to deploy.
    if(!report.offlineReady)process.exitCode=2;
  } catch(error){console.error(error.message);process.exitCode=2;}
}
